import type Stripe from "stripe";
import { ZERO_DECIMAL, approxUsd } from "@retryhawk/core";

// Business metrics for a connected Stripe account: MRR, revenue, subscriptions,
// churn and payment health. Pure functions over a light copy of Stripe's
// subscriptions and invoices, so they can be tested without Stripe.
//
// History is rebuilt from Stripe's records (subscription start and end dates,
// paid and failed invoices), so a merchant who connects today still sees the
// last 12 months, not an empty chart.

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
}

const DAY = 86_400;
const BILLABLE = new Set(["active", "past_due"]);

/* ----------------------------- From Stripe objects ----------------------------- */

const customerId = (c: string | Stripe.Customer | Stripe.DeletedCustomer | null) => (typeof c === "string" ? c : (c?.id ?? ""));

export function toSubLite(s: Stripe.Subscription): SubLite {
  let period = 0;
  let monthly = 0;
  for (const it of s.items.data) {
    const r = it.price.recurring;
    if (!r) continue;
    const amount = (it.price.unit_amount ?? 0) * (it.quantity ?? 1);
    const months = r.interval === "year" ? 12 : r.interval === "month" ? 1 : r.interval === "week" ? 12 / 52 : 1 / 30;
    period += amount;
    monthly += amount / (months * (r.interval_count || 1));
  }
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
    currency: s.currency.toUpperCase(),
    periodAmount: Math.round(period),
    monthlyAmount: Math.round(monthly),
  };
}

export function toInvoiceLite(i: Stripe.Invoice): InvoiceLite {
  return {
    id: i.id ?? "",
    customer: customerId(i.customer),
    created: i.created,
    status: i.status ?? "draft",
    amountDue: i.amount_due,
    amountPaid: i.amount_paid,
    currency: i.currency.toUpperCase(),
    attemptCount: i.attempt_count,
    paidAt: i.status_transitions?.paid_at ?? null,
  };
}

/* ---------------------------------- Metrics ---------------------------------- */

export interface StripeMetrics {
  currency: string;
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
export function convertMinor(minor: number, from: string, to: string) {
  if (from === to || !minor) return minor;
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

const monthKey = (unix: number) => new Date(unix * 1000).toISOString().slice(0, 7);

/** Last day of a month (yyyy-mm) at 23:59:59 UTC, or `now` for the current month. */
function monthEnd(key: string, now: number) {
  const [y, m] = key.split("-").map(Number);
  return Math.min(Date.UTC(y, m, 1) / 1000 - 1, now);
}

export function computeStripeMetrics(subs: SubLite[], invoices: InvoiceLite[], nowMs = Date.now()): StripeMetrics {
  const now = Math.floor(nowMs / 1000);

  // Display currency: the one carrying the most recurring revenue (or invoices if no subscriptions).
  const weight = new Map<string, number>();
  for (const s of subs) if (BILLABLE.has(s.status)) weight.set(s.currency, (weight.get(s.currency) ?? 0) + approxUsd(s.monthlyAmount, s.currency));
  if (!weight.size) for (const i of invoices) weight.set(i.currency, (weight.get(i.currency) ?? 0) + approxUsd(i.amountDue, i.currency));
  const currency = [...weight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "USD";
  const all = new Set([...subs.map((s) => s.currency), ...invoices.map((i) => i.currency)]);
  const c = (minor: number, from: string) => convertMinor(minor, from, currency);

  const mrrAt = (t: number) => subs.filter((s) => billableAt(s, t)).reduce((a, s) => a + c(s.monthlyAmount, s.currency), 0);

  const live = subs.filter((s) => BILLABLE.has(s.status) && (s.endedAt === null || s.endedAt > now));
  const mrr = live.filter((s) => s.trialEnd === null || s.trialEnd <= now).reduce((a, s) => a + c(s.monthlyAmount, s.currency), 0);
  const payingCustomers = new Set(live.map((s) => s.customer)).size;

  const t30 = now - 30 * DAY;
  const billable30 = subs.filter((s) => billableAt(s, t30));
  const churned30 = subs.filter((s) => s.endedAt !== null && s.endedAt > t30 && s.endedAt <= now && s.created <= s.endedAt).length;

  const paidIn = (from: number, to: number) =>
    invoices.filter((i) => i.status === "paid" && i.amountPaid > 0 && (i.paidAt ?? i.created) > from && (i.paidAt ?? i.created) <= to).reduce((a, i) => a + c(i.amountPaid, i.currency), 0);

  // Payment health over 90 days: invoices Stripe tried to charge at least once.
  const t90 = now - 90 * DAY;
  const attempted = invoices.filter((i) => i.created > t90 && i.attemptCount >= 1 && i.amountDue > 0 && i.status !== "void" && i.status !== "draft");
  const paidFirstTry = attempted.filter((i) => i.status === "paid" && i.attemptCount === 1);
  const failed = attempted.filter((i) => !(i.status === "paid" && i.attemptCount === 1));
  const recovered = failed.filter((i) => i.status === "paid");
  const outstanding = failed.filter((i) => i.status === "open" || i.status === "uncollectible");

  // Twelve months of history, oldest first.
  const months: string[] = [];
  const d = new Date(nowMs);
  for (let k = 11; k >= 0; k--) months.push(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - k, 1)).toISOString().slice(0, 7));
  const monthly = months.map((month) => {
    const inMonth = invoices.filter((i) => monthKey(i.paidAt ?? i.created) === month);
    return {
      month,
      revenue: inMonth.filter((i) => i.status === "paid").reduce((a, i) => a + c(i.amountPaid, i.currency), 0),
      failed: invoices
        .filter((i) => monthKey(i.created) === month && i.attemptCount >= 1 && !(i.status === "paid" && i.attemptCount === 1) && i.status !== "void" && i.status !== "draft")
        .reduce((a, i) => a + c(i.amountDue, i.currency), 0),
      mrr: mrrAt(monthEnd(month, now)),
    };
  });

  const renewals = live.filter((s) => !s.cancelAtPeriodEnd && s.periodEnd !== null && s.periodEnd > now && s.periodEnd <= now + 7 * DAY);
  const cancelling = live.filter((s) => s.cancelAtPeriodEnd);
  const firsts = [...subs.map((s) => s.created), ...invoices.map((i) => i.created)];

  return {
    currency,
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
    cancelling: { count: cancelling.length, mrr: cancelling.reduce((a, s) => a + c(s.monthlyAmount, s.currency), 0) },
    monthly,
    trackingSince: firsts.length ? new Date(Math.min(...firsts) * 1000).toISOString() : null,
  };
}
