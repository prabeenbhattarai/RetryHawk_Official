// Stripe's own figures from the Metrics API (POST /v2/data/analytics/metric_query):
// the MRR, ARR and subscriber counts Stripe shows on its dashboard, for the
// connected account. Used in place of RetryHawk's own calculation whenever Stripe
// answers, so the numbers match Stripe exactly.

const URL = "https://api.stripe.com/v2/data/analytics/metric_query";
const VERSION = "2026-11-18.preview";
const DAY_MS = 86_400_000;
/** Stripe allows at most 92 days per query at day granularity. */
const MAX_DAYS = 92;

export interface OfficialMetrics {
  /** MRR at each day, oldest first, in the account's time zone, minor units. */
  dailyMrr: { date: string; mrr: number }[];
  mrr: number;
  arr: number;
  activeSubscribers: number | null;
  refreshedAt: string | null;
}

type Row = { timestamp: string; results: { name: string; value: string | number }[] };

function key() {
  return process.env.STRIPE_SECRET_KEY?.trim().replace(/^["']|["']$/g, "") ?? "";
}

async function query(account: string, body: Record<string, unknown>, retry = true): Promise<{ data: Row[]; refreshed_at?: string }> {
  const headers: Record<string, string> = { Authorization: `Bearer ${key()}`, "Stripe-Version": VERSION, "Content-Type": "application/json" };
  // Connected accounts: v2 APIs take Stripe-Context instead of Stripe-Account.
  if (account && account !== "self") headers["Stripe-Context"] = account;
  const res = await fetch(URL, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  const json = (await res.json().catch(() => ({}))) as { data?: Row[]; refreshed_at?: string; error?: { message?: string; code?: string } };
  // Busy (5 queries a second per key, shared by all companies): wait and try once more.
  if (res.status === 429 && retry) {
    await new Promise((r) => setTimeout(r, 1200));
    return query(account, body, false);
  }
  if (!res.ok) throw new Error(`Stripe metrics: ${json.error?.code ?? res.status} ${json.error?.message ?? ""}`.trim());
  return { data: json.data ?? [], refreshed_at: json.refreshed_at };
}

const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** Stripe's MRR history, ARR and subscriber count for an account. Throws if Stripe won't answer. */
export async function officialStripeMetrics(account: string, opts: { currency: string; timeZone?: string; days?: number; nowMs?: number }): Promise<OfficialMetrics> {
  if (!key()) throw new Error("STRIPE_SECRET_KEY isn't set");
  const now = opts.nowMs ?? Date.now();
  const days = opts.days ?? 400;
  const tz = opts.timeZone;
  const currency = opts.currency.toLowerCase();
  const dateOf = (ts: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));

  // Day by day, in windows Stripe accepts, newest window first so a failure loses the least.
  const end = now - 60_000;
  const windows: [number, number][] = [];
  for (let to = end; to > end - days * DAY_MS; to -= MAX_DAYS * DAY_MS) windows.push([Math.max(to - MAX_DAYS * DAY_MS, end - days * DAY_MS), to]);
  // One at a time: Stripe allows 5 metric queries per second per key.
  const results: Awaited<ReturnType<typeof query>>[] = [];
  for (const [from, to] of windows) {
    results.push(await query(account, { metrics: [{ name: "revenue.mrr" }, { name: "revenue.arr" }], starts_at: iso(from), ends_at: iso(to), granularity: "day", currency, ...(tz ? { timezone: tz } : {}) }));
    await new Promise((r) => setTimeout(r, 250));
  }
  const byDate = new Map<string, { mrr: number; arr: number }>();
  for (const r of results)
    for (const row of r.data) {
      const v = (n: string) => Number(row.results.find((x) => x.name === n)?.value ?? 0);
      byDate.set(dateOf(row.timestamp), { mrr: Math.round(v("revenue.mrr")), arr: Math.round(v("revenue.arr")) });
    }
  const dates = [...byDate.keys()].sort();
  if (!dates.length) throw new Error("Stripe metrics: no data");
  const last = byDate.get(dates.at(-1)!)!;

  // Paying subscribers, as Stripe counts them (one per customer, no trials or free plans).
  const subs = await query(account, { metrics: [{ name: "active_subscribers.count" }], starts_at: iso(end - 2 * DAY_MS), ends_at: iso(end), granularity: "day", ...(tz ? { timezone: tz } : {}) }).catch(() => null);
  const subRow = subs?.data.at(-1);

  return {
    dailyMrr: dates.map((date) => ({ date, mrr: byDate.get(date)!.mrr })),
    mrr: last.mrr,
    arr: last.arr,
    activeSubscribers: subRow ? Number(subRow.results[0]?.value ?? 0) : null,
    refreshedAt: results[0]?.refreshed_at ?? null,
  };
}
