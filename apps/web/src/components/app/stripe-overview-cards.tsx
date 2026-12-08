"use client";

import { useMemo, useState } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, cn } from "@/components/ui";

// Mirrors Stripe's Home overview: the same cards and definitions over a chosen date
// range, compared with the previous period. Figures come from the account's own
// payments (exact settled amounts and exchange rates), in its currency and time zone.

export type DayActivity = { date: string; gross: number; net: number; fees: number; refunded: number; succeeded: number; uncaptured: number; blocked: number; failed: number; disputed: number; newCustomers: number };

type Range = "7d" | "4w" | "3m" | "12m" | "mtd" | "qtd" | "ytd" | "custom";
const RANGES: { id: Range; label: string }[] = [
  { id: "7d", label: "Last 7 days" },
  { id: "4w", label: "Last 4 weeks" },
  { id: "3m", label: "Last 3 months" },
  { id: "12m", label: "Last 12 months" },
  { id: "mtd", label: "Month to date" },
  { id: "qtd", label: "Quarter to date" },
  { id: "ytd", label: "Year to date" },
  { id: "custom", label: "Custom dates" },
];

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const diffDays = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/** [start, end] dates for the range and the same-length period before it. */
function periods(range: Range, today: string, custom?: { from: string; to: string }) {
  const [y, m] = today.split("-").map(Number);
  let start: string;
  if (range === "custom" && custom) {
    const [lo, hi] = custom.from <= custom.to ? [custom.from, custom.to] : [custom.to, custom.from];
    const from = lo;
    const to = hi > today ? today : hi;
    const len = diffDays(from, to) + 1;
    return { start: from, end: to, prevStart: addDays(from, -len), prevEnd: addDays(from, -1), len };
  }
  if (range === "7d") start = addDays(today, -6);
  else if (range === "4w") start = addDays(today, -27);
  else if (range === "3m") start = addDays(today, -89);
  else if (range === "12m") start = addDays(today, -364);
  else if (range === "mtd") start = `${y}-${String(m).padStart(2, "0")}-01`;
  else if (range === "qtd") start = `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
  else start = `${y}-01-01`;
  const len = diffDays(start, today) + 1;
  return { start, end: today, prevStart: addDays(start, -len), prevEnd: addDays(start, -1), len };
}

const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function StripeOverviewCards({ activity, dailyMrr, currency }: { activity: DayActivity[]; dailyMrr: { date: string; mrr: number }[]; currency: string }) {
  const [range, setRange] = useState<Range>("4w");
  const [compare, setCompare] = useState(true);
  const money = (minor: number) => new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100);

  const today = activity.at(-1)?.date ?? dailyMrr.at(-1)?.date ?? new Date().toISOString().slice(0, 10);
  const earliest = activity[0]?.date ?? addDays(today, -399);
  const [custom, setCustom] = useState({ from: addDays(today, -34), to: today });
  const p = periods(range, today, custom);

  const view = useMemo(() => {
    const byDate = new Map(activity.map((d) => [d.date, d]));
    const mrrBy = new Map(dailyMrr.map((d) => [d.date, d.mrr]));
    const days = (start: string, n: number) => Array.from({ length: n }, (_, i) => addDays(start, i));
    const cur = days(p.start, p.len);
    const prev = days(p.prevStart, p.len);
    const pick = (ds: string[], k: keyof DayActivity) => ds.map((d) => (byDate.get(d)?.[k] as number) ?? 0);
    const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    const series = (k: keyof DayActivity) => cur.map((d, i) => ({ date: d, value: pick([d], k)[0], prev: compare ? pick([prev[i]], k)[0] : undefined }));
    const mrrSeries = cur.map((d, i) => ({ date: d, value: mrrBy.get(d) ?? 0, prev: compare ? (mrrBy.get(prev[i]) ?? 0) : undefined }));
    return {
      gross: { now: total(pick(cur, "gross")), prev: total(pick(prev, "gross")), series: series("gross") },
      net: { now: total(pick(cur, "net")), prev: total(pick(prev, "net")), series: series("net") },
      newCustomers: { now: total(pick(cur, "newCustomers")), prev: total(pick(prev, "newCustomers")), series: series("newCustomers") },
      failed: { now: total(pick(cur, "failed")), prev: total(pick(prev, "failed")), series: series("failed") },
      mrr: { now: mrrBy.get(p.end) ?? dailyMrr.at(-1)?.mrr ?? 0, prev: mrrBy.get(p.prevEnd) ?? 0, series: mrrSeries },
      payments: {
        succeeded: total(pick(cur, "succeeded")),
        uncaptured: total(pick(cur, "uncaptured")),
        refunded: total(pick(cur, "refunded")),
        blocked: total(pick(cur, "blocked")),
        failed: total(pick(cur, "failed")),
      },
    };
  }, [activity, dailyMrr, p.start, p.len, p.prevStart, p.end, p.prevEnd, compare]);

  const pay = view.payments;
  const payTotal = pay.succeeded + pay.uncaptured + pay.refunded + pay.blocked + pay.failed;
  const PAY = [
    { k: "succeeded", label: "Succeeded", color: "#7c74e8", v: pay.succeeded },
    { k: "uncaptured", label: "Uncaptured", color: "#2f6fe0", v: pay.uncaptured },
    { k: "refunded", label: "Refunded", color: "#1aa2b8", v: pay.refunded },
    { k: "blocked", label: "Blocked", color: "#e6761f", v: pay.blocked },
    { k: "failed", label: "Failed", color: "#c2244a", v: pay.failed },
  ];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px]">
        <label className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 shadow-card">
          <span className="text-muted">Date range</span>
          <select value={range} onChange={(e) => setRange(e.target.value as Range)} className="cursor-pointer bg-transparent font-medium text-ink outline-none">
            {RANGES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        {range === "custom" ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 shadow-card">
            <input type="date" aria-label="From" value={custom.from} min={earliest} max={today} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} className="cursor-pointer bg-transparent text-ink outline-none" />
            <span className="text-muted">→</span>
            <input type="date" aria-label="To" value={custom.to} min={earliest} max={today} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} className="cursor-pointer bg-transparent text-ink outline-none" />
          </span>
        ) : (
          <span className="text-muted">
            {fmtDate(p.start)} → {fmtDate(p.end)}
          </span>
        )}
        <button type="button" onClick={() => setCompare((c) => !c)} className={cn("cursor-pointer rounded-full border px-3 py-1.5 font-medium shadow-card", compare ? "border-line bg-surface text-ink" : "border-line text-muted")}>
          {compare ? "Comparing to previous period" : "Compare to previous period"}
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <Card className="p-5">
          <Head title="Payments" hint="Every payment attempt in the period: what succeeded (after refunds), is still uncaptured, was refunded, blocked by Radar, or failed." />
          <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-paper-2">
            {payTotal > 0 && PAY.map((x) => (x.v > 0 ? <span key={x.k} style={{ width: `${(x.v / payTotal) * 100}%`, background: x.color }} /> : null))}
          </div>
          <ul className="mt-3 divide-y divide-line text-[13px]">
            {PAY.map((x) => (
              <li key={x.k} className="flex items-center gap-2 py-2">
                <span className="size-2.5 rounded-sm" style={{ background: x.color }} />
                <span className="flex-1 text-ink-2">{x.label}</span>
                <span className="font-medium num">{money(x.v)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Metric title="Gross volume" hint="Successful payments before refunds, disputes and fees, at the amount Stripe settled in your currency." value={money(view.gross.now)} prev={money(view.gross.prev)} compare={compare} data={view.gross.series} money={money} />
        <Metric title="MRR" hint="Monthly recurring revenue at the end of the period: active and past-due subscriptions (not trials), after coupons, excluding tax, at your account's exchange rates." value={money(view.mrr.now)} prev={money(view.mrr.prev)} compare={compare} data={view.mrr.series} money={money} />
        <Metric title="Net volume" hint="Gross volume minus Stripe fees, refunds and disputes." value={money(view.net.now)} prev={money(view.net.prev)} compare={compare} data={view.net.series} money={money} />
        <Metric title="Failed payments" hint="Payments the bank declined in the period (not counting ones Radar blocked)." value={money(view.failed.now)} prev={money(view.failed.prev)} compare={compare} data={view.failed.series} money={money} />
        <Metric title="New customers" hint="Customers created in the period." value={String(view.newCustomers.now)} prev={String(view.newCustomers.prev)} compare={compare} data={view.newCustomers.series} money={(n) => String(n)} />
      </div>
    </div>
  );
}

function Head({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex items-center gap-1.5 text-[14px] font-semibold text-ink" title={hint}>
      {title}
      <span className="grid size-3.5 place-items-center rounded-full border border-line-2 text-[8px] font-normal text-faint">i</span>
    </div>
  );
}

function Metric({ title, hint, value, prev, compare, data, money }: { title: string; hint: string; value: string; prev: string; compare: boolean; data: { date: string; value: number; prev?: number }[]; money: (n: number) => string }) {
  return (
    <Card className="p-5">
      <Head title={title} hint={hint} />
      <div className="font-display mt-1 text-[26px] leading-none text-ink num">{value}</div>
      {compare && <div className="mt-1 text-[12px] text-muted num">{prev} previous period</div>}
      <div className="mt-3 h-[120px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <XAxis dataKey="date" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={80} tick={{ fill: "var(--color-faint)", fontSize: 10 }} tickFormatter={(d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} />
            <YAxis hide domain={[0, "auto"]} />
            <Tooltip
              cursor={{ stroke: "var(--color-line-2)" }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="rounded-lg bg-night px-3 py-2 text-[12px] text-white shadow-pop">
                    <div className="mb-0.5 text-[11px] text-white/55">{new Date(`${label}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}</div>
                    {payload.map((x) => (
                      <div key={String(x.dataKey)} className="flex gap-3">
                        <span className="text-white/70">{x.dataKey === "prev" ? "Previous period" : title}</span>
                        <span className="num ml-auto font-medium">{money(Number(x.value))}</span>
                      </div>
                    ))}
                  </div>
                ) : null
              }
            />
            {compare && <Line type="linear" dataKey="prev" stroke="var(--color-line-2)" strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />}
            <Line type="linear" dataKey="value" stroke="var(--chart-2)" strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
