"use client";

import { AlertTriangle, CalendarClock, RefreshCw, Users } from "lucide-react";
import { useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge, Button, Card, Delta, Skeleton, cn } from "@/components/ui";
import { api, useApi } from "@/lib/client";
import { ago, delta, money, pct } from "@/lib/format";

// "Your Stripe business": MRR, revenue, subscriptions and payment health of the
// connected account, with 12 months rebuilt from Stripe's history.

type MrrLine = { id: string; customer: string; status: string; list: number; discount: number; tax: number; mrr: number; notes: string[] };

type Metrics = {
  currency: string;
  mrrBreakdown?: MrrLine[];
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
  | { state: "ready"; account: string; livemode: boolean; computedAt: string; metrics: Metrics; truncated: boolean; stale?: string };

const monthLabel = (m: string) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
const monthLong = (m: string) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export function StripeBusiness() {
  const { data, setData } = useApi<Overview>("/api/stripe/overview");
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    try {
      setData(await api<Overview>("/api/stripe/overview?refresh=1"));
    } finally {
      setRefreshing(false);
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
  const axisFmt = (minor: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: cur, notation: "compact", maximumFractionDigits: 1 }).format(minor / 100);
  const hasHistory = m.monthly.some((x) => x.revenue || x.mrr || x.failed);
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

      {/* Headline numbers */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="MRR" value={fmt(m.mrr)} delta={delta(m.mrr, m.mrrPrev30)} sub="vs 30 days ago" strong hint="Monthly recurring revenue: active and past-due subscriptions (not trials), after coupons and discounts, excluding tax. Usage-based plans use their latest invoice." />
        <Tile label="ARR" value={fmt(m.arr)} sub="MRR × 12" hint="Annual run rate: MRR × 12." />
        <Tile label="Revenue · 30 days" value={fmt(m.revenue30)} delta={delta(m.revenue30, m.revenuePrev30)} sub="vs previous 30 days" hint="Paid subscription invoices in the last 30 days, excluding tax, minus refunds. One-off payments outside invoices aren't included." />
        <Tile label="Active subscriptions" value={String(m.activeSubscriptions)} sub={[m.trialing && `${m.trialing} trialing`, m.pastDue && `${m.pastDue} past due`].filter(Boolean).join(" · ") || `${m.newSubscriptions30} new in 30 days`} />
        <Tile label="Paid first time · 90 days" value={p.attempted ? pct(p.successRate, 0) : "–"} sub={p.attempted ? `${p.failed} of ${p.attempted} charges failed` : "No charges yet"} />
        <Tile label="Churn · 30 days" value={pct(m.churnRate30, 1)} invert delta={undefined} sub={`${m.churned30} cancelled`} hint="Subscriptions that ended in the last 30 days, out of those billing 30 days ago." />
      </div>

      {/* Trends */}
      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <Card className="p-5">
          <div className="text-[13px] font-semibold">MRR, last 12 months</div>
          <div className="mt-0.5 text-[11px] text-muted">Rebuilt from subscription start and end dates at today&apos;s prices</div>
          {hasHistory ? <MrrChart data={m.monthly} fmt={fmt} axisFmt={axisFmt} /> : <Empty />}
        </Card>
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[13px] font-semibold">Revenue and failed payments by month</div>
              <div className="mt-0.5 text-[11px] text-muted">Failed counts every invoice that didn&apos;t go through on the first try</div>
            </div>
            <Legend />
          </div>
          {hasHistory ? <RevenueChart data={m.monthly} fmt={fmt} axisFmt={axisFmt} /> : <Empty />}
        </Card>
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
        <details className="mt-3 rounded-2xl border border-line bg-surface shadow-card">
          <summary className="cursor-pointer px-5 py-3 text-[13px] font-semibold text-ink">
            How your MRR of {money(m.mrr, cur, { cents: true })} is calculated <span className="font-normal text-muted">· {m.mrrBreakdown.length} subscription{m.mrrBreakdown.length === 1 ? "" : "s"}, compare with Stripe line by line</span>
          </summary>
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
                  <th className="px-5 py-2 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {m.mrrBreakdown.map((l) => (
                  <tr key={l.id} className={cn(l.mrr === 0 && "text-faint")}>
                    <td className="px-5 py-2">
                      <div className="font-medium">{l.customer}</div>
                      <div className="font-mono text-[10px] text-faint">{l.id}</div>
                    </td>
                    <td className="py-2 capitalize">{l.status.replace("_", " ")}</td>
                    <td className="py-2 text-right num">{money(l.list, cur, { cents: true })}</td>
                    <td className="py-2 text-right num">{l.discount ? `−${money(l.discount, cur, { cents: true })}` : "–"}</td>
                    <td className="py-2 text-right num">{l.tax ? `−${money(l.tax, cur, { cents: true })}` : "–"}</td>
                    <td className="py-2 text-right font-semibold num">{money(l.mrr, cur, { cents: true })}</td>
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
                  <td />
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

function Legend() {
  return (
    <div className="flex shrink-0 items-center gap-3 text-[11px] text-muted">
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm" style={{ background: "var(--chart-1)" }} /> Revenue
      </span>
      <span className="flex items-center gap-1.5">
        <span className="size-2.5 rounded-sm" style={{ background: "var(--chart-2)" }} /> Failed
      </span>
    </div>
  );
}

function Empty() {
  return <div className="grid h-[200px] place-items-center text-[12px] text-faint">Nothing to chart yet. New activity in Stripe shows up here.</div>;
}

const axis = { tickLine: false, axisLine: false, tick: { fill: "var(--color-faint)", fontSize: 11 } } as const;

function Tip({ active, payload, label, fmt, names }: { active?: boolean; payload?: { dataKey: string; value: number; color: string }[]; label?: string; fmt: (n: number) => string; names: Record<string, string> }) {
  if (!active || !payload?.length || !label) return null;
  return (
    <div className="rounded-lg bg-night px-3 py-2 text-[12px] text-white shadow-pop">
      <div className="mb-1 text-[11px] text-white/55">
        {monthLong(label)}
        {label === new Date().toISOString().slice(0, 7) && " (so far)"}
      </div>
      {payload.map((p) => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="text-white/70">{names[p.dataKey]}</span>
          <span className="num ml-auto pl-4 font-medium">{fmt(p.value)}</span>
        </div>
      ))}
    </div>
  );
}

function MrrChart({ data, fmt, axisFmt }: { data: Metrics["monthly"]; fmt: (n: number) => string; axisFmt: (n: number) => string }) {
  return (
    <div className="mt-3 h-[200px]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="mrrFill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="month" tickFormatter={monthLabel} {...axis} interval="preserveStartEnd" />
          <YAxis tickFormatter={(v) => axisFmt(Number(v))} width={52} {...axis} />
          <Tooltip cursor={{ stroke: "var(--color-line-2)", strokeWidth: 1 }} content={<Tip fmt={fmt} names={{ mrr: "MRR" }} />} />
          <Area type="monotone" dataKey="mrr" stroke="var(--chart-1)" strokeWidth={2} fill="url(#mrrFill)" activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--color-surface)" }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function RevenueChart({ data, fmt, axisFmt }: { data: Metrics["monthly"]; fmt: (n: number) => string; axisFmt: (n: number) => string }) {
  return (
    <div className="mt-3 h-[200px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 6, right: 6, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="month" tickFormatter={monthLabel} {...axis} interval="preserveStartEnd" />
          <YAxis tickFormatter={(v) => axisFmt(Number(v))} width={52} {...axis} />
          <Tooltip cursor={{ fill: "var(--color-paper-2)", opacity: 0.6 }} content={<Tip fmt={fmt} names={{ revenue: "Revenue", failed: "Failed" }} />} />
          <Bar dataKey="revenue" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Bar dataKey="failed" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
