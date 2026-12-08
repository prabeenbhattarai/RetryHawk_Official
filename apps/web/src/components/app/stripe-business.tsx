"use client";

import { AlertTriangle, CalendarClock, RefreshCw, Users } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, Delta, Skeleton, cn } from "@/components/ui";
import { api, useApi } from "@/lib/client";
import { ago, money, pct } from "@/lib/format";

// "Your Stripe business": MRR, revenue, subscriptions and payment health of the
// connected account, with 12 months rebuilt from Stripe's history.

import { StripeOverviewCards, type DayActivity } from "./stripe-overview-cards";

type MrrLine = { id: string; customer: string; status: string; list: number; discount: number; tax: number; mrr: number; notes: string[]; check?: { ok: boolean; invoiced: number; expected: number; at: number } };
type MrrSettings = { recurringDiscounts: boolean; oneTimeDiscounts: boolean };

type Metrics = {
  currency: string;
  dailyMrr?: { date: string; mrr: number }[];
  mrrBreakdown?: MrrLine[];
  mrrCheck?: { checked: number; differ: number };
  timeZone?: string;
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
  churnRate30: number;
  revenue30: number;
  revenuePrev30: number;
  revenue12m: number;
  payments90: { attempted: number; paidFirstTry: number; failed: number; recoveredAfterFailure: number; failedAmount: number; recoveredAmount: number; outstandingAmount: number; successRate: number };
  renewals7d: { count: number; amount: number };
  cancelling: { count: number; mrr: number };
  monthly: { month: string; revenue: number; failed: number; mrr: number }[];
  trackingSince: string | null;
};

type Overview =
  | { state: "not_connected" }
  | { state: "no_key"; message: string }
  | { state: "error"; message: string; account: string }
  | { state: "ready"; account: string; livemode: boolean; computedAt: string; metrics: Metrics; mrrSettings?: MrrSettings; truncated: boolean; stale?: string; activity?: DayActivity[] };

const monthLong = (m: string) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export function StripeBusiness() {
  const { data, setData } = useApi<Overview>("/api/stripe/overview");
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function refresh() {
    setRefreshing(true);
    try {
      setData(await api<Overview>("/api/stripe/overview?refresh=1"));
    } finally {
      setRefreshing(false);
    }
  }

  async function saveSettings(next: MrrSettings) {
    setSaving(true);
    setSaveError(null);
    try {
      setData(await api<Overview>("/api/stripe/overview", { method: "PATCH", body: JSON.stringify(next) }));
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  if (!data) return <Skeleton className="mb-6 h-[420px] w-full rounded-2xl" />;
  if (data.state === "not_connected") return null;
  if (data.state !== "ready") {
    return (
      <Card className="mb-6 flex items-center gap-3 p-4 text-[13px] text-muted">
        <AlertTriangle className="size-4 shrink-0 text-amber" />
        <span className="flex-1">{data.message}</span>
        {data.state === "error" && (
          <Button size="sm" variant="secondary" loading={refreshing} onClick={refresh}>
            Try again
          </Button>
        )}
      </Card>
    );
  }

  const m = data.metrics;
  const cur = m.currency;
  // Whole units below 10,000 (A$1,652), short above (A$126.5K).
  const fmt = (minor: number) => (Math.abs(minor) >= 1_000_000 ? money(minor, cur, { compact: true }) : money(minor, cur));
  const p = m.payments90;

  return (
    <section className="mb-6" aria-labelledby="stripe-business">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id="stripe-business" className="font-display text-[22px] tracking-tight text-ink">
          Your Stripe business
        </h2>
        <Badge tone={data.livemode ? "green" : "neutral"}>{data.livemode ? "Live" : "Test mode"}</Badge>
        <span className="font-mono text-[11px] text-faint">{data.account}</span>
        <span className="flex-1" />
        <span className="text-[11px] text-faint">Updated {ago(data.computedAt)}</span>
        <Button size="sm" variant="ghost" loading={refreshing} onClick={refresh} icon={<RefreshCw className="size-3.5" />}>
          Refresh
        </Button>
      </div>

      {data.stale && (
        <p className="mb-3 rounded-xl border border-amber/30 bg-amber-soft px-4 py-2.5 text-[12px] text-[#8a5a0c]">
          Couldn&apos;t refresh from Stripe just now ({data.stale}). These are the numbers from {ago(data.computedAt)}; try Refresh in a minute.
        </p>
      )}

      {/* The same cards and definitions as Stripe's Home overview */}
      <StripeOverviewCards activity={data.activity ?? []} dailyMrr={m.dailyMrr ?? []} currency={cur} />

      {/* Subscription health */}
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="ARR" value={fmt(m.arr)} sub="MRR × 12" hint="Annual run rate: MRR × 12." />
        <Tile label="Active subscriptions" value={String(m.activeSubscriptions)} sub={[m.trialing && `${m.trialing} trialing`, m.pastDue && `${m.pastDue} past due`].filter(Boolean).join(" · ") || `${m.newSubscriptions30} new in 30 days`} />
        <Tile label="Paid first time · 90 days" value={p.attempted ? pct(p.successRate, 0) : "–"} sub={p.attempted ? `${p.failed} of ${p.attempted} charges failed` : "No charges yet"} />
        <Tile label="Churn · 30 days" value={pct(m.churnRate30, 1)} invert delta={undefined} sub={`${m.churned30} cancelled`} hint="Subscriptions that ended in the last 30 days, out of those billing 30 days ago." />
      </div>

      {/* Smaller facts */}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Fact icon={<Users className="size-4" />} label="Paying customers" value={String(m.payingCustomers)} sub={`${fmt(m.arpu)} average per month`} />
        <Fact icon={<CalendarClock className="size-4" />} label="Renewing in 7 days" value={fmt(m.renewals7d.amount)} sub={`${m.renewals7d.count} subscription${m.renewals7d.count === 1 ? "" : "s"}`} />
        <Fact
          icon={<AlertTriangle className="size-4" />}
          label="Failed in 90 days"
          value={fmt(p.failedAmount)}
          sub={`${fmt(p.recoveredAmount)} paid later · ${fmt(p.outstandingAmount)} still owed`}
          tone={p.outstandingAmount ? "warn" : undefined}
        />
        <Fact
          icon={<CalendarClock className="size-4" />}
          label="Cancelling at period end"
          value={fmt(m.cancelling.mrr)}
          sub={`${m.cancelling.count} subscription${m.cancelling.count === 1 ? "" : "s"} · MRR at risk`}
          tone={m.cancelling.count ? "warn" : undefined}
        />
      </div>

      <p className="mt-2 text-[11px] text-faint">
        {m.trackingSince ? `Stripe history from ${new Date(m.trackingSince).toLocaleDateString("en-US", { month: "long", year: "numeric" })}. ` : "No Stripe history yet. "}
        Calculated like Stripe&apos;s billing analytics: MRR after coupons and without tax, revenue without tax and net of refunds, months in {m.timeZone && m.timeZone !== "UTC" ? m.timeZone.replace(/_/g, " ") : "UTC"} time. Hover a number for its definition.{" "}
        {m.mixedCurrencies && `Shown in ${cur}; other currencies converted at approximate rates. `}
        {data.truncated && "Very large account: the newest 5,000 subscriptions and 10,000 invoices are included."}
      </p>

      {m.mrrBreakdown && m.mrrBreakdown.length > 0 && (
        <details className="mt-3 rounded-2xl border border-line bg-surface shadow-card" open={!!m.mrrCheck?.differ || undefined}>
          <summary className="cursor-pointer px-5 py-3 text-[13px] font-semibold text-ink">
            How your MRR of {money(m.mrr, cur, { cents: true })} is calculated <span className="font-normal text-muted">· {m.mrrBreakdown.length} subscription{m.mrrBreakdown.length === 1 ? "" : "s"}, compare with Stripe line by line</span>
            {m.mrrCheck && m.mrrCheck.checked > 0 && (
              <span className={cn("ml-2 rounded-full px-2 py-0.5 text-[11px] font-medium", m.mrrCheck.differ ? "bg-amber-soft text-[#8a5a0c]" : "bg-forest/10 text-forest")}>
                {m.mrrCheck.differ ? `${m.mrrCheck.differ} of ${m.mrrCheck.checked} differ from their latest invoice` : `All ${m.mrrCheck.checked} match their latest invoice`}
              </span>
            )}
          </summary>
          {data.mrrSettings && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line px-5 py-3 text-[12px] text-ink-2">
              <span className="text-muted">Match your Stripe MRR settings (Stripe: Billing › Overview › Configure). Forever coupons are always subtracted.</span>
              {(
                [
                  ["recurringDiscounts", "Subtract repeating discounts"],
                  ["oneTimeDiscounts", "Subtract one-time discounts"],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-3.5 accent-forest"
                    checked={data.mrrSettings![k]}
                    disabled={saving}
                    onChange={(e) => saveSettings({ ...data.mrrSettings!, [k]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
              {saving && <span className="text-faint">Recalculating…</span>}
              {saveError && <span className="text-[#8a5a0c]">{saveError}</span>}
            </div>
          )}
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-[12px]">
              <thead className="bg-paper-2/50 text-left text-[11px] text-muted">
                <tr>
                  <th className="px-5 py-2 font-medium">Customer</th>
                  <th className="py-2 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Price / month</th>
                  <th className="py-2 text-right font-medium">Coupon</th>
                  <th className="py-2 text-right font-medium">Tax removed</th>
                  <th className="py-2 text-right font-medium">MRR</th>
                  <th className="py-2 text-right font-medium" title="What Stripe invoiced for this period, after discounts">Last invoice</th>
                  <th className="px-5 py-2 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {m.mrrBreakdown.map((l) => (
                  <tr key={l.id} className={cn(l.mrr === 0 && "text-faint", l.check && !l.check.ok && "bg-amber-soft/60")}>
                    <td className="px-5 py-2">
                      <div className="font-medium">{l.customer}</div>
                      <div className="font-mono text-[10px] text-faint">{l.id}</div>
                    </td>
                    <td className="py-2 capitalize">{l.status.replace("_", " ")}</td>
                    <td className="py-2 text-right num">{money(l.list, cur, { cents: true })}</td>
                    <td className="py-2 text-right num">{l.discount ? `−${money(l.discount, cur, { cents: true })}` : "–"}</td>
                    <td className="py-2 text-right num">{l.tax ? `−${money(l.tax, cur, { cents: true })}` : "–"}</td>
                    <td className="py-2 text-right font-semibold num">{money(l.mrr, cur, { cents: true })}</td>
                    <td className="py-2 text-right num" title={l.check ? `RetryHawk expects ${money(l.check.expected, cur, { cents: true })} a period` : "No invoice for this period to compare"}>
                      {l.check ? (
                        <span className={l.check.ok ? "text-forest" : "font-semibold text-[#8a5a0c]"}>
                          {money(l.check.invoiced, cur, { cents: true })} {l.check.ok ? "✓" : "≠"}
                        </span>
                      ) : (
                        "–"
                      )}
                    </td>
                    <td className="px-5 py-2 text-muted">{l.notes.join(" · ") || "–"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-line font-semibold">
                <tr>
                  <td className="px-5 py-2" colSpan={5}>
                    Total MRR
                  </td>
                  <td className="py-2 text-right num">{money(m.mrr, cur, { cents: true })}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        </details>
      )}

      {/* Screen readers and copy-paste: the chart data as a table */}
      <table className="sr-only">
        <caption>Monthly MRR, revenue and failed payments in {cur}</caption>
        <thead>
          <tr>
            <th>Month</th>
            <th>MRR</th>
            <th>Revenue</th>
            <th>Failed</th>
          </tr>
        </thead>
        <tbody>
          {m.monthly.map((x) => (
            <tr key={x.month}>
              <td>{monthLong(x.month)}</td>
              <td>{money(x.mrr, cur)}</td>
              <td>{money(x.revenue, cur)}</td>
              <td>{money(x.failed, cur)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Tile({ label, value, sub, delta: d, invert, strong, hint }: { label: string; value: string; sub?: string; delta?: number; invert?: boolean; strong?: boolean; hint?: string }) {
  return (
    <Card className={cn("p-4", strong && "border-forest/25")} title={hint}>
      <div className="flex items-center gap-1 text-[11px] font-medium text-muted">
        {label}
        {hint && <span className="grid size-3.5 place-items-center rounded-full border border-line-2 text-[8px] text-faint">i</span>}
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="font-display text-[26px] leading-none tracking-tight text-ink num">{value}</span>
        {d !== undefined && Number.isFinite(d) && <Delta value={d} invert={invert} />}
      </div>
      {sub && <div className="mt-1.5 truncate text-[11px] text-faint">{sub}</div>}
    </Card>
  );
}

function Fact({ icon, label, value, sub, tone }: { icon: React.ReactNode; label: string; value: string; sub: string; tone?: "warn" }) {
  return (
    <Card className="flex items-start gap-3 p-4">
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", tone === "warn" ? "bg-amber-soft text-[#8a5a0c]" : "bg-paper-2 text-ink-2")}>{icon}</span>
      <div className="min-w-0">
        <div className="text-[11px] text-muted">{label}</div>
        <div className="text-[17px] font-semibold text-ink num">{value}</div>
        <div className="truncate text-[11px] text-faint">{sub}</div>
      </div>
    </Card>
  );
}


