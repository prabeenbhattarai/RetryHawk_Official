import type Stripe from "stripe";
import { ZERO_DECIMAL, approxUsd, localParts, zonedToUtc } from "@retryhawk/core";

// Business metrics for a connected Stripe account: MRR, revenue, subscriptions,
// churn and payment health. Pure functions over a light copy of Stripe's
// subscriptions and invoices, so they can be tested without Stripe.
//
// History is rebuilt from Stripe's records (subscription start and end dates,
// paid and failed invoices), so a merchant who connects today still sees the
// last 12 months, not an empty chart.
//
// Definitions follow Stripe's billing analytics:
//  - MRR: active and past-due subscriptions (not trials), after coupons and
//    discounts active at that moment, excluding tax. Usage-based and tiered
//    subscriptions use their latest invoice (net of discounts, excluding tax).
//  - Revenue: paid subscription invoices excluding tax, minus refunds.
//  - Months are calendar months in the Stripe account's time zone, amounts in its
//    default currency (others converted at approximate rates).

export interface SubLite {
  id: string;
  customer: string;
  status: string; // active | past_due | trialing | canceled | unpaid | incomplete | incomplete_expired | paused
  created: number; // unix seconds
  endedAt: number | null;
  trialEnd: number | null;
  periodEnd: number | null;
  cancelAtPeriodEnd: boolean;
  currency: string; // upper case
  /** Recurring amount per billing period, minor units, before discounts. */
  periodAmount: number;
  /** The same amount normalised to one month. */
  monthlyAmount: number;
  /** Coupons on the subscription (and its items), with when they apply. */
  discounts?: DiscountLite[];
  /** Metered or tiered prices: no fixed amount, so MRR comes from the latest invoice. */
  usageBased?: boolean;
  /** Length of one billing period in months (1 monthly, 12 yearly). */
  monthsPerPeriod?: number;
  /** Prices include tax: Stripe's MRR takes the tax back out. */
  taxInclusive?: boolean;
  /** Customer name or email, for the MRR breakdown. */
  customerName?: string | null;
  /** A coupon is attached but its details couldn't be read (e.g. deleted in Stripe): use the latest invoice's discount. */
  unresolvedDiscount?: boolean;
  /** Collection is paused (pause_collection): Stripe takes it out of MRR. */
  paused?: boolean;
  /** Some items are metered usage, which Stripe leaves out of MRR. */
  meteredExcluded?: boolean;
}

export interface DiscountLite {
  percentOff: number | null;
  /** Fixed amount off each invoice, minor units of the subscription's currency. */
  amountOff: number | null;
  start: number | null;
  end: number | null;
  /** Already worked out per month (item-level and product-restricted coupons). */
  monthlyOff?: number;
  /** Stripe coupon duration: forever, repeating (for some months) or once. */
  duration?: "forever" | "repeating" | "once" | null;
  /** Coupon details unreadable (deleted coupon): the discount comes from the latest invoice. */
  fromInvoice?: boolean;
  name?: string | null;
}

/**
 * Which discounts come off MRR. Stripe always subtracts forever coupons; repeating and
 * one-time discounts each have a switch (Billing overview > Configure) the API doesn't expose.
 */
export interface MrrDiscountSettings {
  recurring: boolean;
  oneTime: boolean;
}

export interface RefundLite {
  amount: number;
  currency: string;
  created: number;
}

export interface InvoiceLite {
  id: string;
  customer: string;
  created: number;
  status: string; // draft | open | paid | uncollectible | void
  amountDue: number;
  amountPaid: number;
  currency: string;
  attemptCount: number;
  paidAt: number | null;
  /** Invoice total including tax. */
  total?: number;
  subscription?: string | null;
  /** Tax on the invoice (total minus total excluding tax). */
  tax?: number;
  /** Total after discounts, excluding tax: what usage-based MRR is read from. */
  totalExcludingTax?: number | null;
  periodStart?: number | null;
  periodEnd?: number | null;
  /** Before discounts, excluding tax. */
  subtotalExcludingTax?: number | null;
  /** Total of all discounts applied on the invoice. */
  discountTotal?: number;
  /** Before discounts, as priced (includes tax when prices include tax). */
  subtotal?: number | null;
  /** subscription_create | subscription_cycle | subscription_update | manual ... */
  billingReason?: string | null;
}

const DAY = 86_400;
const BILLABLE = new Set(["active", "past_due"]);

/* ----------------------------- From Stripe objects ----------------------------- */

const customerId = (c: string | Stripe.Customer | Stripe.DeletedCustomer | null) => (typeof c === "string" ? c : (c?.id ?? ""));

type CouponLike = {
  id?: string;
  name?: string | null;
  percent_off?: number | null;
  amount_off?: number | null;
  currency?: string | null;
  currency_options?: Record<string, { amount_off?: number | null }> | null;
  duration?: string | null;
  applies_to?: { products?: string[] } | null;
};
export type CouponLookup = (id: string) => CouponLike | undefined;

type ReadDiscount = { d: DiscountLite; products: string[] | null } | null;

/**
 * A coupon from a Stripe discount (older API: discount.coupon; newer: discount.source.coupon,
 * often just an id, looked up in `lookup`). Unreadable coupons come back as `fromInvoice`.
 */
function discountLite(raw: unknown, currency: string, lookup?: CouponLookup): ReadDiscount {
  if (!raw) return null;
  const x = (typeof raw === "string" ? {} : raw) as { start?: number | null; end?: number | null; coupon?: unknown; source?: { coupon?: unknown } };
  const ref = (x.coupon ?? x.source?.coupon) as CouponLike | string | undefined;
  const coupon = typeof ref === "string" ? lookup?.(ref) : ref;
  const when = { start: x.start ?? null, end: x.end ?? null };
  if (!coupon) return { d: { percentOff: null, amountOff: null, ...when, fromInvoice: true, duration: x.end ? "repeating" : null }, products: null };
  const duration = coupon.duration === "forever" || coupon.duration === "repeating" || coupon.duration === "once" ? coupon.duration : null;
  let amountOff = coupon.amount_off ?? null;
  // Amount-off coupons are in one currency, with optional amounts for others.
  if (amountOff && coupon.currency && coupon.currency.toUpperCase() !== currency) amountOff = coupon.currency_options?.[currency.toLowerCase()]?.amount_off ?? null;
  if (!coupon.percent_off && !amountOff) return null;
  const products = coupon.applies_to?.products?.length ? coupon.applies_to.products : null;
  return { d: { percentOff: coupon.percent_off ?? null, amountOff, ...when, duration, name: coupon.name ?? coupon.id ?? null }, products };
}

const productId = (p: unknown) => (typeof p === "string" ? p : ((p as { id?: string } | null)?.id ?? ""));

export function toSubLite(s: Stripe.Subscription, coupons?: CouponLookup): SubLite {
  const currency = s.currency.toUpperCase();
  let usageBased = false;
  let taxInclusive = false;
  let meteredExcluded = false;
  let monthsPerPeriod = 1;
  type Item = { period: number; monthly: number; product: string; discounts: unknown[] };
  const items: Item[] = [];
  s.items.data.forEach((it, idx) => {
    const r = it.price.recurring;
    if (!r) return;
    // Stripe leaves metered usage out of MRR.
    if (r.usage_type === "metered") {
      meteredExcluded = true;
      return;
    }
    // Tiered prices have no single amount: MRR comes from the latest invoice.
    if (it.price.unit_amount == null) usageBased = true;
    if (it.price.tax_behavior === "inclusive") taxInclusive = true;
    const period = (it.price.unit_amount ?? 0) * (it.quantity ?? 1);
    const months = (r.interval === "year" ? 12 : r.interval === "month" ? 1 : r.interval === "week" ? 12 / 52 : 1 / 30) * (r.interval_count || 1);
    if (idx === 0 || !items.length) monthsPerPeriod = months;
    items.push({ period, monthly: period / months, product: productId(it.price.product), discounts: (it as { discounts?: unknown[] }).discounts ?? [] });
  });
  const monthly = items.reduce((a, i) => a + i.monthly, 0);

  const discounts: DiscountLite[] = [];
  /** A coupon limited to some products only takes money off those items. */
  const add = (r: ReadDiscount, scope: Item[]) => {
    if (!r) return;
    const { d, products } = r;
    const hit = products ? scope.filter((i) => products.includes(i.product)) : scope;
    const base = hit.reduce((a, i) => a + i.monthly, 0);
    if (d.fromInvoice || (!products && scope === items)) return void discounts.push(d);
    if (!base) return;
    const off = d.percentOff ? (base * d.percentOff) / 100 : Math.min(base, (d.amountOff ?? 0) / monthsPerPeriod);
    discounts.push({ ...d, percentOff: null, amountOff: null, monthlyOff: off, name: d.percentOff ? `${d.name ?? "coupon"} (${d.percentOff}% off ${products ? "some products" : "one item"})` : d.name });
  };
  const own = (s as { discounts?: unknown[] }).discounts ?? [];
  for (const d of own) add(discountLite(d, currency, coupons), items);
  // A coupon on the customer applies to their subscriptions unless the subscription has its own.
  const cust = typeof s.customer === "object" && s.customer && !("deleted" in s.customer && s.customer.deleted) ? (s.customer as Stripe.Customer) : null;
  if (!own.length && cust?.discount) add(discountLite(cust.discount, currency, coupons), items);
  for (const it of items) for (const d of it.discounts) add(discountLite(d, currency, coupons), [it]);

  const periodEnds = s.items.data.map((it) => (it as { current_period_end?: number }).current_period_end).filter((n): n is number => typeof n === "number");
  return {
    id: s.id,
    customer: customerId(s.customer),
    status: s.status,
    created: s.start_date || s.created,
    endedAt: s.ended_at ?? null,
    trialEnd: s.trial_end ?? null,
    periodEnd: periodEnds.length ? Math.min(...periodEnds) : null,
    cancelAtPeriodEnd: s.cancel_at_period_end,
    currency,
    periodAmount: Math.round(items.reduce((a, i) => a + i.period, 0)),
    monthlyAmount: Math.round(monthly),
    discounts,
    usageBased,
    monthsPerPeriod,
    taxInclusive,
    customerName: cust?.name || cust?.email || null,
    ...(discounts.some((d) => d.fromInvoice) ? { unresolvedDiscount: true } : {}),
    ...(s.pause_collection ? { paused: true } : {}),
    ...(meteredExcluded ? { meteredExcluded: true } : {}),
  };
}

export function toInvoiceLite(i: Stripe.Invoice): InvoiceLite {
  return {
    id: i.id ?? "",
    customer: customerId(i.customer),
    created: i.created,
    status: i.status ?? "draft",
    amountDue: i.amount_due,
    total: i.total ?? i.amount_due,
    amountPaid: i.amount_paid,
    currency: i.currency.toUpperCase(),
    attemptCount: i.attempt_count,
    paidAt: i.status_transitions?.paid_at ?? null,
    subscription: (() => {
      const sub = i.parent?.subscription_details?.subscription;
      return typeof sub === "string" ? sub : (sub?.id ?? null);
    })(),
    tax: Math.max(0, (i.total ?? 0) - (i.total_excluding_tax ?? i.total ?? 0)),
    totalExcludingTax: i.total_excluding_tax ?? null,
    periodStart: i.period_start ?? null,
    periodEnd: i.period_end ?? null,
    subtotalExcludingTax: i.subtotal_excluding_tax ?? i.subtotal ?? null,
    discountTotal: (i.total_discount_amounts ?? []).reduce((a, d) => a + (d.amount ?? 0), 0),
    subtotal: i.subtotal ?? null,
    billingReason: i.billing_reason ?? null,
  };
}

export function toRefundLite(r: Stripe.Refund): RefundLite | null {
  if (r.status !== "succeeded") return null;
  return { amount: r.amount, currency: r.currency.toUpperCase(), created: r.created };
}

/* ---------------------------------- Metrics ---------------------------------- */

export interface MrrLine {
  id: string;
  customer: string;
  status: string;
  list: number;
  discount: number;
  tax: number;
  mrr: number;
  notes: string[];
  /** This period's invoice compared with RetryHawk's figure (before tax handling and MRR settings). */
  check?: { ok: boolean; invoiced: number; expected: number; at: number };
}

export interface StripeMetrics {
  currency: string;
  /** Each subscription's part of MRR (largest first, up to 200). */
  mrrBreakdown?: MrrLine[];
  /** "stripe" when MRR, ARR and subscribers come from Stripe's Metrics API (exact); else RetryHawk's own calculation. */
  mrrSource?: "stripe" | "retryhawk";
  /** How many subscriptions were checked against their latest invoice, and how many differ. */
  mrrCheck?: { checked: number; differ: number };
  /** MRR at the end of each day, oldest first, in the account's time zone. */
  dailyMrr?: { date: string; mrr: number }[];
  /** Time zone the calendar months are counted in (the Stripe account's). */
  timeZone?: string;
  /** True when the account bills in more than one currency; others are converted at approximate rates. */
  mixedCurrencies: boolean;
  mrr: number;
  mrrPrev30: number;
  arr: number;
  activeSubscriptions: number;
  trialing: number;
  pastDue: number;
  payingCustomers: number;
  arpu: number;
  newSubscriptions30: number;
  churned30: number;
  /** Share of subscriptions billable 30 days ago that have since ended. */
  churnRate30: number;
  revenue30: number;
  revenuePrev30: number;
  revenue12m: number;
  payments90: {
    attempted: number;
    paidFirstTry: number;
    failed: number;
    recoveredAfterFailure: number;
    failedAmount: number;
    recoveredAmount: number;
    outstandingAmount: number;
    successRate: number;
  };
  renewals7d: { count: number; amount: number };
  cancelling: { count: number; mrr: number };
  monthly: { month: string; revenue: number; failed: number; mrr: number }[];
  trackingSince: string | null;
}

const unit = (currency: string) => (ZERO_DECIMAL.has(currency) ? 1 : 100);

/** Convert minor units between currencies using the approximate rates in @retryhawk/core. */
/**
 * Convert minor units between currencies. `fx` holds exact rates into `to` taken from the
 * account's own Stripe settlements (major units of `to` per major unit of the key); without
 * one, the approximate rates in @retryhawk/core are used.
 */
export function convertMinor(minor: number, from: string, to: string, fx?: Record<string, number>) {
  if (from === to || !minor) return minor;
  const rate = fx?.[from];
  if (rate) return Math.round((minor / unit(from)) * rate * unit(to));
  const usd = approxUsd(minor, from);
  const usdPerUnit = approxUsd(unit(to), to) || 1;
  return Math.round((usd / usdPerUnit) * unit(to));
}

function billableAt(s: SubLite, t: number) {
  if (s.created > t) return false;
  if (s.endedAt !== null && s.endedAt <= t) return false;
  if (s.trialEnd !== null && s.trialEnd > t) return false;
  return !["incomplete", "incomplete_expired"].includes(s.status);
}

export interface MetricsOptions {
  /** Succeeded refunds, subtracted from revenue when they happened. */
  refunds?: RefundLite[];
  /** The Stripe account's time zone: months are calendar months there. */
  timeZone?: string;
  /** The Stripe account's default currency, used for display. */
  currency?: string;
  /** Exact exchange rates into the account currency, from its own settlements. */
  fx?: Record<string, number>;
  /** How many days of daily MRR to return (default 400). */
  dailyDays?: number;
  /** Match the Stripe account's MRR settings for repeating and one-time discounts (default: both subtracted). */
  discounts?: MrrDiscountSettings;
}

/** "2026-12" for a moment, in a time zone. */
function monthKey(unix: number, tz: string) {
  const p = localParts(new Date(unix * 1000), tz);
  return `${p.y}-${String(p.m).padStart(2, "0")}`;
}

/** The last second of a month (yyyy-mm) in a time zone, or `now` for the current month. */
function monthEnd(key: string, now: number, tz: string) {
  const [y, m] = key.split("-").map(Number);
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };
  return Math.min(Math.floor(zonedToUtc(next.y, next.m, 1, 0, 0, tz).getTime() / 1000) - 1, now);
}

/** Paid amount of an invoice without tax. */
const paidExTax = (i: InvoiceLite) => Math.max(0, i.amountPaid - (i.tax ?? 0));

export function computeStripeMetrics(subs: SubLite[], invoices: InvoiceLite[], nowMs = Date.now(), opts: MetricsOptions = {}): StripeMetrics {
  const now = Math.floor(nowMs / 1000);
  const tz = opts.timeZone || "UTC";
  const refunds = opts.refunds ?? [];

  // Usage-based subscriptions: their invoices, newest first, to read MRR from.
  const subInvoices = new Map<string, InvoiceLite[]>();
  for (const i of invoices) {
    if (!i.subscription || i.status === "void" || i.status === "draft") continue;
    subInvoices.set(i.subscription, [...(subInvoices.get(i.subscription) ?? []), i]);
  }
  for (const list of subInvoices.values()) list.sort((a, b) => b.created - a.created);

  // Unpaid and paused subscriptions leave MRR (Stripe counts them as churn) from when that happened.
  const inactiveFrom = new Map<string, number>();
  for (const s of subs) {
    if (s.endedAt !== null) continue;
    if (s.status === "unpaid") inactiveFrom.set(s.id, subInvoices.get(s.id)?.find((i) => i.status === "open" || i.status === "uncollectible")?.created ?? now - DAY);
    else if (s.status === "paused") inactiveFrom.set(s.id, s.trialEnd ?? now - DAY);
    else if (s.paused) inactiveFrom.set(s.id, now - DAY);
  }
  const billable = (s: SubLite, t: number) => billableAt(s, t) && !(inactiveFrom.has(s.id) && t >= inactiveFrom.get(s.id)!);

  /** One subscription's monthly amount at a moment: list price, after discounts, after tax (its currency). */
  const monthlyParts = (s: SubLite, t: number, all = false) => {
    const notes: string[] = [];
    if (s.usageBased) {
      const inv = subInvoices.get(s.id)?.find((i) => i.created <= t);
      if (!inv) return { list: 0, afterDiscount: 0, final: 0, notes: ["Usage-based: no invoice yet"] };
      const amount = inv.totalExcludingTax ?? Math.max(0, inv.amountDue - (inv.tax ?? 0));
      const days = inv.periodStart && inv.periodEnd && inv.periodEnd > inv.periodStart ? (inv.periodEnd - inv.periodStart) / DAY : 30.44;
      const final = Math.max(0, Math.round(amount / Math.max(days / 30.44, 1 / 30)));
      return { list: final, afterDiscount: final, final, notes: ["Usage-based: from the latest invoice"] };
    }
    const set = opts.discounts ?? { recurring: true, oneTime: true };
    const money = (m: number) => (m / unit(s.currency)).toFixed(2);
    const label = (d: DiscountLite) => (d.name ? `"${d.name}"` : "Coupon");
    const kind = (d: DiscountLite) => (d.duration === "once" ? "one-time" : d.duration === "repeating" || (d.duration == null && d.end !== null) ? "repeating" : "forever");
    /** Stripe's MRR settings: forever coupons always count, the others follow the switches. */
    const counts = (d: DiscountLite) => (all ? true : kind(d) === "one-time" ? set.oneTime : kind(d) === "repeating" ? set.recurring : true);
    const live = (s.discounts ?? []).filter((d) => (d.start ?? 0) <= t && (d.end === null || d.end > t));
    let v = s.monthlyAmount;
    for (const d of live) {
      if (d.fromInvoice || d.percentOff) continue;
      if (!counts(d)) {
        notes.push(`${label(d)} (${kind(d)}) not subtracted, per your MRR settings`);
        continue;
      }
      const off = d.monthlyOff ?? (d.amountOff ?? 0) / (s.monthsPerPeriod || 1);
      v -= off;
      notes.push(`${label(d)}: ${money(off)} off a month (${kind(d)})`);
    }
    for (const d of live) {
      if (!d.percentOff) continue;
      if (!counts(d)) {
        notes.push(`${label(d)} ${d.percentOff}% off (${kind(d)}) not subtracted, per your MRR settings`);
        continue;
      }
      v *= 1 - d.percentOff / 100;
      notes.push(`${label(d)}: ${d.percentOff}% off (${kind(d)})`);
    }
    // Discounts whose details aren't readable, and one-time discounts already used up, show
    // only on the invoice: take the share Stripe actually discounted on this period's invoice.
    const invoiceOff = () => {
      const inv = subInvoices.get(s.id)?.find((i) => i.created <= t && (i.subtotal ?? i.subtotalExcludingTax ?? 0) > 0);
      const base = inv?.subtotal ?? inv?.subtotalExcludingTax ?? 0;
      return inv && base ? { inv, off: Math.min(1, Math.max(0, (inv.discountTotal ?? 0) / base)) } : null;
    };
    const hidden = live.find((d) => d.fromInvoice);
    if (hidden) {
      const r = invoiceOff();
      if (!counts(hidden)) notes.push(`Coupon (${kind(hidden)}) not subtracted, per your MRR settings`);
      else if (r && r.off > 0) {
        v *= 1 - r.off;
        notes.push(`Coupon (details not shared by Stripe, likely deleted): ${Math.round(r.off * 1000) / 10}% off, read from the latest invoice`);
      } else notes.push("Has a coupon Stripe didn't share details of, and no discounted invoice to read it from");
    } else if (!live.length) {
      const r = invoiceOff();
      const current = r && r.off > 0 && t - r.inv.created <= ((s.monthsPerPeriod || 1) * 31 + 3) * DAY;
      if (current && (all || set.oneTime)) {
        v *= 1 - r.off;
        notes.push(`One-time discount on this period's invoice: ${Math.round(r.off * 1000) / 10}% off`);
      } else if (current) notes.push(`This period's invoice had a one-time discount (${Math.round(r.off * 1000) / 10}% off), not subtracted per your MRR settings`);
    }
    const afterDiscount = Math.max(0, v);
    let final = afterDiscount;
    if (s.taxInclusive) {
      // Prices include tax: take it back out at the rate on the latest invoice.
      const inv = subInvoices.get(s.id)?.find((i) => i.created <= t && (i.total ?? 0) > 0);
      if (inv && (inv.tax ?? 0) > 0 && inv.total) {
        final = afterDiscount * ((inv.total - (inv.tax ?? 0)) / inv.total);
        notes.push(`Price includes tax: ${Math.round(((inv.tax ?? 0) / (inv.total - (inv.tax ?? 0))) * 1000) / 10}% removed`);
      } else notes.push("Price includes tax (no taxed invoice yet to remove it)");
    }
    if (s.monthsPerPeriod && s.monthsPerPeriod !== 1) notes.push(s.monthsPerPeriod === 12 ? "Yearly plan ÷ 12" : `Billed every ${Math.round(s.monthsPerPeriod * 10) / 10} months`);
    return { list: s.monthlyAmount, afterDiscount: Math.round(afterDiscount), final: Math.max(0, Math.round(final)), notes };
  };
  const monthlyAt = (s: SubLite, t: number) => monthlyParts(s, t).final;

  // Display currency: the account's default, else the one carrying the most recurring revenue.
  const weight = new Map<string, number>();
  for (const s of subs) if (BILLABLE.has(s.status)) weight.set(s.currency, (weight.get(s.currency) ?? 0) + approxUsd(s.monthlyAmount, s.currency));
  if (!weight.size) for (const i of invoices) weight.set(i.currency, (weight.get(i.currency) ?? 0) + approxUsd(i.amountDue, i.currency));
  const currency = opts.currency?.toUpperCase() || ([...weight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "USD");
  const all = new Set([...subs.map((s) => s.currency), ...invoices.map((i) => i.currency), currency]);
  const c = (minor: number, from: string) => convertMinor(minor, from, currency, opts.fx);

  const mrrAt = (t: number) => subs.filter((s) => billable(s, t)).reduce((a, s) => a + c(monthlyAt(s, t), s.currency), 0);

  const live = subs.filter((s) => BILLABLE.has(s.status) && !s.paused && (s.endedAt === null || s.endedAt > now));
  // One rule everywhere: the MRR card, the daily chart and the breakdown add up the same way.
  const mrr = mrrAt(now);
  const payingCustomers = new Set(live.map((s) => s.customer)).size;

  const t30 = now - 30 * DAY;
  const billable30 = subs.filter((s) => billable(s, t30));
  const churned30 = subs.filter((s) => s.endedAt !== null && s.endedAt > t30 && s.endedAt <= now && s.created <= s.endedAt).length;

  // Revenue: paid invoices without tax, minus refunds made in the same window.
  const refundedIn = (from: number, to: number) => refunds.filter((r) => r.created > from && r.created <= to).reduce((a, r) => a + c(r.amount, r.currency), 0);
  const paidIn = (from: number, to: number) =>
    invoices.filter((i) => i.status === "paid" && i.amountPaid > 0 && (i.paidAt ?? i.created) > from && (i.paidAt ?? i.created) <= to).reduce((a, i) => a + c(paidExTax(i), i.currency), 0) -
    refundedIn(from, to);

  // Payment health over 90 days: invoices Stripe tried to charge at least once.
  const t90 = now - 90 * DAY;
  const attempted = invoices.filter((i) => i.created > t90 && i.attemptCount >= 1 && i.amountDue > 0 && i.status !== "void" && i.status !== "draft");
  const paidFirstTry = attempted.filter((i) => i.status === "paid" && i.attemptCount === 1);
  const failed = attempted.filter((i) => !(i.status === "paid" && i.attemptCount === 1));
  const recovered = failed.filter((i) => i.status === "paid");
  const outstanding = failed.filter((i) => i.status === "open" || i.status === "uncollectible");

  // Twelve calendar months in the account's time zone, oldest first.
  const months: string[] = [];
  const here = localParts(new Date(nowMs), tz);
  for (let k = 11; k >= 0; k--) {
    const idx = here.y * 12 + (here.m - 1) - k;
    months.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`);
  }
  const monthly = months.map((month) => {
    const inMonth = invoices.filter((i) => monthKey(i.paidAt ?? i.created, tz) === month);
    const refunded = refunds.filter((r) => monthKey(r.created, tz) === month).reduce((a, r) => a + c(r.amount, r.currency), 0);
    return {
      month,
      revenue: inMonth.filter((i) => i.status === "paid").reduce((a, i) => a + c(paidExTax(i), i.currency), 0) - refunded,
      failed: invoices
        .filter((i) => monthKey(i.created, tz) === month && i.attemptCount >= 1 && !(i.status === "paid" && i.attemptCount === 1) && i.status !== "void" && i.status !== "draft")
        .reduce((a, i) => a + c(i.amountDue, i.currency), 0),
      mrr: mrrAt(monthEnd(month, now, tz)),
    };
  });

  const renewals = live.filter((s) => !s.cancelAtPeriodEnd && s.periodEnd !== null && s.periodEnd > now && s.periodEnd <= now + 7 * DAY);
  const cancelling = live.filter((s) => s.cancelAtPeriodEnd);
  const firsts = [...subs.map((s) => s.created), ...invoices.map((i) => i.created)];

  // Every subscription and what it adds to MRR, so it can be checked against Stripe line by line.
  /** What Stripe invoiced this period against what RetryHawk expects it to charge. */
  const invoiceCheck = (s: SubLite) => {
    if (s.usageBased || s.meteredExcluded || !billable(s, now)) return undefined;
    const inv = subInvoices.get(s.id)?.find((i) => i.created <= now && (i.billingReason === "subscription_cycle" || i.billingReason === "subscription_create") && i.subtotal != null);
    if (!inv || now - inv.created > ((s.monthsPerPeriod || 1) * 31 + 3) * DAY) return undefined;
    const invoiced = Math.max(0, (inv.subtotal ?? 0) - (inv.discountTotal ?? 0));
    const expected = Math.round(monthlyParts(s, now, true).afterDiscount * (s.monthsPerPeriod || 1));
    return { ok: Math.abs(invoiced - expected) <= Math.max(2, expected * 0.01), invoiced: c(invoiced, s.currency), expected: c(expected, s.currency), at: inv.created };
  };

  // Every subscription and what it adds to MRR, so it can be checked against Stripe line by line.
  const shown = new Set([...BILLABLE, "trialing", "unpaid", "paused"]);
  const lines = subs
    .filter((s) => shown.has(s.status) && (s.endedAt === null || s.endedAt > now))
    .map((s): MrrLine => {
      const p = monthlyParts(s, now);
      const trial = s.trialEnd !== null && s.trialEnd > now;
      const counted = billable(s, now);
      const why = trial
        ? "Trial: not counted until it ends"
        : s.status === "unpaid"
          ? "Unpaid: Stripe counts it as churned, not in MRR"
          : s.status === "paused" || s.paused
            ? "Paused: not in MRR while paused"
            : null;
      const notes = [...(why ? [why] : []), ...p.notes, ...(s.meteredExcluded ? ["Metered usage left out, as Stripe does"] : []), ...(s.currency !== currency ? [`Converted from ${s.currency}`] : [])];
      const check = invoiceCheck(s);
      if (check && !check.ok) notes.push("Differs from this period's invoice: a plan, quantity or coupon change since then?");
      return {
        id: s.id,
        customer: s.customerName || s.customer,
        status: s.paused && s.status === "active" ? "paused" : s.status,
        list: c(p.list, s.currency),
        discount: c(p.list - p.afterDiscount, s.currency),
        tax: c(p.afterDiscount - p.final, s.currency),
        mrr: counted ? c(p.final, s.currency) : 0,
        notes,
        ...(check ? { check } : {}),
      };
    })
    .sort((a, b) => b.mrr - a.mrr || b.list - a.list);
  const mrrBreakdown = lines.slice(0, 200);
  const mrrCheck = { checked: lines.filter((l) => l.check).length, differ: lines.filter((l) => l.check && !l.check.ok).length };

  return {
    currency,
    timeZone: tz,
    mrrBreakdown,
    mrrCheck,
    dailyMrr: (() => {
      // MRR at the end of each day, for the overview charts (same rule as the monthly view).
      const out: { date: string; mrr: number }[] = [];
      const days = opts.dailyDays ?? 400;
      for (let k = days - 1; k >= 0; k--) {
        const t = now - k * DAY;
        const p = localParts(new Date(t * 1000), tz);
        out.push({ date: `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`, mrr: mrrAt(t) });
      }
      return out;
    })(),
    mixedCurrencies: all.size > 1,
    mrr,
    mrrPrev30: mrrAt(t30),
    arr: mrr * 12,
    activeSubscriptions: live.length,
    trialing: subs.filter((s) => s.status === "trialing").length,
    pastDue: subs.filter((s) => s.status === "past_due").length,
    payingCustomers,
    arpu: payingCustomers ? Math.round(mrr / payingCustomers) : 0,
    newSubscriptions30: subs.filter((s) => s.created > t30 && !["incomplete", "incomplete_expired"].includes(s.status)).length,
    churned30,
    churnRate30: billable30.length ? churned30 / billable30.length : 0,
    revenue30: paidIn(t30, now),
    revenuePrev30: paidIn(now - 60 * DAY, t30),
    revenue12m: monthly.reduce((a, m) => a + m.revenue, 0),
    payments90: {
      attempted: attempted.length,
      paidFirstTry: paidFirstTry.length,
      failed: failed.length,
      recoveredAfterFailure: recovered.length,
      failedAmount: failed.reduce((a, i) => a + c(i.amountDue, i.currency), 0),
      recoveredAmount: recovered.reduce((a, i) => a + c(i.amountPaid, i.currency), 0),
      outstandingAmount: outstanding.reduce((a, i) => a + c(i.amountDue - i.amountPaid, i.currency), 0),
      successRate: attempted.length ? paidFirstTry.length / attempted.length : 1,
    },
    renewals7d: { count: renewals.length, amount: renewals.reduce((a, s) => a + c(s.periodAmount, s.currency), 0) },
    cancelling: { count: cancelling.length, mrr: cancelling.reduce((a, s) => a + c(monthlyAt(s, now), s.currency), 0) },
    monthly,
    trackingSince: firsts.length ? new Date(Math.min(...firsts) * 1000).toISOString() : null,
  };
}
