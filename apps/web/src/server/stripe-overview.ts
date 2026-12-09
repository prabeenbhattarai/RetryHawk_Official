import "server-only";
import { prisma } from "@retryhawk/db";
import { officialStripeMetrics, readSettings, computeStripeMetrics, dailyActivity, settlementRates, stripe, stripeAccountOpts, toChargeLite, toInvoiceLite, toRefundLite, toSubLite, type DayActivity, type StripeMetrics } from "@retryhawk/recovery";
import type Stripe from "stripe";
import { requireMerchant, requireWriter } from "./session";

// The connected Stripe account's business overview: MRR, revenue, subscriptions,
// churn and payment health. Pulled from Stripe, cached as a snapshot (Stripe calls
// take seconds on big accounts) and written to a daily history row.

const FRESH_MS = 15 * 60_000;
const MAX_SUBS = 5000;
const MAX_INVOICES = 10_000;
const MAX_CHARGES = 10_000;
const MAX_CUSTOMERS = 10_000;

export type StripeOverview =
  | { state: "not_connected" }
  | { state: "no_key"; message: string }
  | { state: "error"; message: string; account: string }
  | {
      state: "ready";
      account: string;
      livemode: boolean;
      computedAt: string;
      metrics: StripeMetrics;
      /** The MRR settings these numbers were worked out with. */
      mrrSettings: { recurringDiscounts: boolean; oneTimeDiscounts: boolean };
      /** Day-by-day payments and customers, for Stripe-style cards over any date range. */
      activity: DayActivity[];
      truncated: boolean;
      history: { day: string; mrr: number; activeSubs: number }[];
      /** Set when a refresh from Stripe failed and these are the last good numbers. */
      stale?: string;
    };

/** Save the company's MRR settings (to match Stripe's) and recompute. */
export async function saveMrrSettings(input: { recurringDiscounts: boolean; oneTimeDiscounts: boolean }) {
  const { merchant } = await requireWriter();
  const row = await prisma().merchant.findUniqueOrThrow({ where: { id: merchant.id }, select: { name: true, settings: true } });
  const current = (row.settings ?? {}) as Record<string, unknown>;
  await prisma().merchant.update({ where: { id: merchant.id }, data: { settings: { ...current, mrr: { recurringDiscounts: !!input.recurringDiscounts, oneTimeDiscounts: !!input.oneTimeDiscounts } } } });
  return overviewFor(merchant.id, {});
}

/** For the signed-in user's company. */
export async function stripeOverview(opts: { refresh?: boolean } = {}): Promise<StripeOverview> {
  const { merchant } = await requireMerchant();
  return overviewFor(merchant.id, opts);
}

/**
 * Daily pass for the cron: records today's metrics for connected companies that
 * don't have a row yet, so history builds up even when nobody opens the dashboard.
 */
export async function recordDailyMetrics(limit = 5) {
  const today = new Date(new Date().toISOString().slice(0, 10));
  const where = { connections: { some: { provider: "stripe" as const, status: "active" as const } }, metricsDaily: { none: { day: today } } };
  // Start at a random place so a company whose Stripe calls keep failing can't block the rest.
  const total = await prisma().merchant.count({ where });
  const skip = total > limit ? Math.floor(Math.random() * (total - limit + 1)) : 0;
  const due = await prisma().merchant.findMany({ where, select: { id: true }, orderBy: { id: "asc" }, skip, take: limit });
  let recorded = 0;
  for (const m of due) {
    const r = await overviewFor(m.id, { refresh: true }).catch(() => null);
    if (r?.state === "ready") recorded++;
  }
  return { checked: due.length, recorded };
}

async function overviewFor(merchantId: string, opts: { refresh?: boolean }): Promise<StripeOverview> {
  const merchant = { id: merchantId };
  const db = prisma();
  const conn = await db.connection.findFirst({ where: { merchantId: merchant.id, provider: "stripe", status: "active" }, orderBy: { connectedAt: "desc" } });
  if (!conn) return { state: "not_connected" };
  const s = stripe();
  if (!s) return { state: "no_key", message: "STRIPE_SECRET_KEY isn't set on this server, so Stripe data can't be read." };

  const [cached, m] = await Promise.all([
    db.stripeSnapshot.findUnique({ where: { merchantId: merchant.id } }),
    db.merchant.findUnique({ where: { id: merchant.id }, select: { stripeChangedAt: true, name: true, settings: true } }),
  ]);
  const mrrSettings = readSettings({ name: m?.name ?? "", settings: m?.settings }).mrr;
  // Changing the MRR settings changes the numbers: part of the cache key.
  const cacheKey = `${conn.externalAccountId}:${conn.livemode ? "live" : "test"}:d${mrrSettings.recurringDiscounts ? 1 : 0}${mrrSettings.oneTimeDiscounts ? 1 : 0}`;
  // Snapshots from before the daily payment figures existed are recomputed.
  // Snapshots from before Stripe's own MRR was read are recomputed too.
  const usable = cached && cached.accountId === cacheKey && Array.isArray((cached.data as { activity?: unknown }).activity) && !!(cached.data as { metrics?: { mrrSource?: string } }).metrics?.mrrSource;
  // Refresh at most once a minute per company: each one reads thousands of Stripe records.
  if (opts.refresh && usable && Date.now() - cached.computedAt.getTime() < 60_000) opts = { ...opts, refresh: false };
  // A webhook since the snapshot means Stripe has newer data than we do.
  const changedSince = !!(cached && m?.stripeChangedAt && m.stripeChangedAt > cached.computedAt);
  if (usable && !opts.refresh && !changedSince && Date.now() - cached.computedAt.getTime() < FRESH_MS) {
    return ready(merchant.id, conn, cached.data as unknown as Snapshot, cached.computedAt, mrrSettings);
  }

  try {
    const req = stripeAccountOpts(conn.externalAccountId);
    const since = Math.floor(Date.now() / 1000) - 400 * 86_400; // a little over a year
    // Same definitions as Stripe's billing analytics: coupons and discounts, refunds,
    // and the account's own time zone and currency.
    const [subs, invoices, refunds, coupons, account] = await Promise.all([
      s.subscriptions.list({ status: "all", limit: 100, expand: ["data.discounts", "data.items.data.discounts", "data.customer"] }, req).autoPagingToArray({ limit: MAX_SUBS }),
      s.invoices.list({ created: { gte: since }, limit: 100 }, req).autoPagingToArray({ limit: MAX_INVOICES }),
      s.refunds.list({ created: { gte: since }, limit: 100 }, req).autoPagingToArray({ limit: MAX_INVOICES }).catch(() => []),
      s.coupons.list({ limit: 100, expand: ["data.applies_to"] }, req).autoPagingToArray({ limit: 1000 }).catch(() => []),
      (conn.externalAccountId === "self" ? s.accounts.retrieveCurrent() : s.accounts.retrieve(conn.externalAccountId)).catch(() => null),
    ]);
    // Every payment with how Stripe settled it (exact amounts, fees and exchange rates),
    // and new customers: the figures on Stripe's Home overview.
    const [charges, customers] = await Promise.all([
      s.charges.list({ created: { gte: since }, limit: 100, expand: ["data.balance_transaction"] }, req).autoPagingToArray({ limit: MAX_CHARGES }),
      s.customers.list({ created: { gte: since }, limit: 100 }, req).autoPagingToArray({ limit: MAX_CUSTOMERS }),
    ]);
    const accountCurrency = (account?.default_currency ?? charges.find((c) => typeof c.balance_transaction === "object")?.currency ?? "usd").toUpperCase();
    const timeZone = account?.settings?.dashboard?.timezone ?? undefined;
    const chargeLites = charges.map(toChargeLite);
    const fx = settlementRates(chargeLites, accountCurrency);
    const activity = dailyActivity(chargeLites, customers.map((c) => c.created), { currency: accountCurrency, timeZone, fx });
    const couponById = new Map<string, Stripe.Coupon>(coupons.map((c) => [c.id, c]));
    // Deleted or archived coupons keep applying to existing subscriptions but drop out of
    // the coupon list: read those one by one.
    const missing = new Set<string>();
    const note = (d: unknown) => {
      const c = (d as { coupon?: unknown; source?: { coupon?: unknown } } | null)?.coupon ?? (d as { source?: { coupon?: unknown } } | null)?.source?.coupon;
      if (typeof c === "string" && !couponById.has(c)) missing.add(c);
    };
    for (const x of subs) {
      for (const d of (x as { discounts?: unknown[] }).discounts ?? []) note(d);
      for (const it of x.items.data) for (const d of (it as { discounts?: unknown[] }).discounts ?? []) note(d);
      if (typeof x.customer === "object" && x.customer && !("deleted" in x.customer && x.customer.deleted)) note((x.customer as { discount?: unknown }).discount);
    }
    await Promise.all(
      [...missing].slice(0, 50).map((id) =>
        s.coupons
          .retrieve(id, { expand: ["applies_to"] }, req)
          .then((c) => couponById.set(id, c))
          .catch(() => null),
      ),
    );
    const metrics = computeStripeMetrics(
      subs.map((x) => toSubLite(x, (id) => couponById.get(id))),
      invoices.map(toInvoiceLite),
      Date.now(),
      {
        refunds: refunds.map(toRefundLite).filter((r): r is NonNullable<typeof r> => !!r),
        timeZone,
        currency: accountCurrency,
        fx,
        discounts: { recurring: mrrSettings.recurringDiscounts, oneTime: mrrSettings.oneTimeDiscounts },
      },
    );
    // Stripe's own MRR, ARR and subscriber count, so the numbers are Stripe's, not an estimate.
    const official = await officialStripeMetrics(conn.externalAccountId, { currency: accountCurrency, timeZone }).catch((e) => {
      console.warn("[stripe overview] Stripe metrics unavailable, using RetryHawk's calculation:", e instanceof Error ? e.message : e);
      return null;
    });
    metrics.mrrSource = official ? "stripe" : "retryhawk";
    if (official) {
      const at30 = official.dailyMrr.at(-31)?.mrr ?? metrics.mrrPrev30;
      Object.assign(metrics, {
        mrrSource: "stripe",
        mrr: official.mrr,
        arr: official.arr,
        mrrPrev30: at30,
        dailyMrr: official.dailyMrr,
        ...(official.activeSubscribers !== null ? { payingCustomers: official.activeSubscribers, arpu: official.activeSubscribers ? Math.round(official.mrr / official.activeSubscribers) : 0 } : {}),
      });
    }
    const snap: Snapshot = { metrics, activity, truncated: subs.length >= MAX_SUBS || invoices.length >= MAX_INVOICES || charges.length >= MAX_CHARGES };
    const computedAt = new Date();
    const day = new Date(computedAt.toISOString().slice(0, 10));
    const row = { currency: metrics.currency, mrrMinor: metrics.mrr, activeSubs: metrics.activeSubscriptions, revenue30: metrics.revenue30, successRate: metrics.payments90.successRate };
    await db.$transaction([
      db.stripeSnapshot.upsert({
        where: { merchantId: merchant.id },
        create: { merchantId: merchant.id, accountId: cacheKey, data: snap as never, computedAt },
        update: { accountId: cacheKey, data: snap as never, computedAt },
      }),
      db.metricDaily.upsert({ where: { merchantId_accountId_day: { merchantId: merchant.id, accountId: conn.externalAccountId, day } }, create: { merchantId: merchant.id, accountId: conn.externalAccountId, day, ...row }, update: row }),
    ]);
    return ready(merchant.id, conn, snap, computedAt, mrrSettings);
  } catch (e) {
    console.error("[stripe overview]", e);
    // Stripe being slow or down shouldn't blank the page: show the last good numbers, and say so.
    if (usable) return { ...(await ready(merchant.id, conn, cached.data as unknown as Snapshot, cached.computedAt, mrrSettings)), stale: e instanceof Error ? e.message.slice(0, 200) : "Stripe didn't answer" } as StripeOverview;
    const message = e instanceof Error && /permission|access/i.test(e.message) ? "RetryHawk doesn't have permission to read this Stripe account. Reconnect Stripe." : "Couldn't read data from Stripe right now. Try Refresh in a minute.";
    return { state: "error", message, account: conn.externalAccountId };
  }
}

type Snapshot = { metrics: StripeMetrics; activity?: DayActivity[]; truncated: boolean };

async function ready(merchantId: string, conn: { externalAccountId: string; livemode: boolean }, snap: Snapshot, computedAt: Date, mrrSettings: { recurringDiscounts: boolean; oneTimeDiscounts: boolean }): Promise<StripeOverview> {
  const rows = await prisma().metricDaily.findMany({ where: { merchantId, accountId: conn.externalAccountId }, orderBy: { day: "asc" }, take: 400 });
  return {
    state: "ready",
    account: conn.externalAccountId,
    livemode: conn.livemode,
    computedAt: computedAt.toISOString(),
    metrics: snap.metrics,
    mrrSettings,
    activity: snap.activity ?? [],
    truncated: snap.truncated,
    history: rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), mrr: r.mrrMinor, activeSubs: r.activeSubs })),
  };
}
