"use client";

import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/cn";
import { usd } from "@/lib/format";
import { useInView } from "./motion";

// "Why it matters" calculator. A projection, clearly labelled as one:
// failed revenue each month, and what is still lost after recovery,
// using the recovery rates stated in the footnote.

const DEFAULT_RATE = 0.38; // typical provider retries alone
const RETRYHAWK_RATE = 0.62; // beta merchant average
const GROWTH = 0.02; // monthly MRR growth assumed in the projection

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// Renewals cluster at the start of quarters and in January
const SEASON = [1.12, 0.96, 1.0, 1.06, 0.97, 0.99, 1.08, 0.95, 1.0, 1.05, 0.98, 1.04];

export const DECLINE_MIX = [
  { label: "Insufficient funds", share: 0.41, color: "#c6f16b", action: "Retried on payday" },
  { label: "Expired or replaced card", share: 0.22, color: "#5560d8", action: "Card update link" },
  { label: "Generic bank decline", share: 0.17, color: "#2f8fc7", action: "Timed retries" },
  { label: "Needs 3D Secure", share: 0.09, color: "#d9931f", action: "Authentication link" },
  { label: "Lost, stolen or fraud", share: 0.04, color: "#e2553f", action: "Never retried" },
  { label: "Other", share: 0.07, color: "#6d7265", action: "Conservative retries" },
];

export function LeakCalculator() {
  const [mrr, setMrr] = useState(40000);
  const [failRate, setFailRate] = useState(0.09);
  const { ref, inView } = useInView(0.15);

  const { rows, totals } = useMemo(() => {
    const rows: { month: string; failed: number; none: number; provider: number; retryhawk: number; band: [number, number] }[] = [];
    let cNone = 0;
    let cDefault = 0;
    let cHawk = 0;
    for (let i = 0; i < MONTHS.length; i++) {
      const failed = mrr * Math.pow(1 + GROWTH, i) * failRate * SEASON[i];
      cNone += failed;
      cDefault += failed * (1 - DEFAULT_RATE);
      cHawk += failed * (1 - RETRYHAWK_RATE);
      rows.push({ month: MONTHS[i], failed: Math.round(failed), none: Math.round(cNone), provider: Math.round(cDefault), retryhawk: Math.round(cHawk), band: [Math.round(cHawk), Math.round(cDefault)] });
    }
    return { rows, totals: { failed: cNone, keptDefault: cNone - cDefault, keptHawk: cNone - cHawk, extra: cDefault - cHawk } };
  }, [mrr, failRate]);

  return (
    <div ref={ref} className="grid gap-6 xl:grid-cols-[380px_1fr]">
      {/* Inputs */}
      <div className="rounded-[28px] border border-white/10 bg-white/[.04] p-7">
        <div className="text-sm font-semibold text-white">Your numbers</div>
        <p className="mt-1 text-xs text-white/50">Move the sliders. Everything on the right updates.</p>

        <Slider
          label="Monthly recurring revenue"
          value={usd(mrr)}
          min={5000}
          max={500000}
          step={5000}
          raw={mrr}
          onChange={setMrr}
          ticks={["$5k", "$250k", "$500k"]}
        />
        <Slider
          label="Share of renewals that fail"
          value={`${(failRate * 100).toFixed(1)}%`}
          min={0.03}
          max={0.15}
          step={0.005}
          raw={failRate}
          onChange={setFailRate}
          ticks={["3%", "9% typical", "15%"]}
        />

        <div className="mt-8 space-y-3 border-t border-white/10 pt-6">
          <Figure label="Fails over 12 months" value={usd(totals.failed)} tone="text-[#ff9b88]" />
          <Figure label="Provider retries alone get back" value={usd(totals.keptDefault)} tone="text-white/70" />
          <Figure label="With RetryHawk you get back" value={usd(totals.keptHawk)} tone="text-revive" big />
        </div>
        <div className="mt-5 rounded-2xl bg-revive px-4 py-3 text-ink">
          <div className="text-xs font-semibold">Extra revenue kept vs default retries</div>
          <div className="font-display heavy text-[34px] leading-tight num">+{usd(totals.extra)}</div>
        </div>
      </div>

      {/* Report */}
      <div className="flex min-w-0 flex-col rounded-[28px] border border-white/10 bg-[#11130e] p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs font-medium tracking-wide text-white/45 uppercase">Projection · next 12 months</div>
            <div className="mt-1 text-lg font-semibold text-white">Revenue still lost after recovery</div>
            <div className="text-xs text-white/45">Cumulative, at {usd(mrr)} MRR growing {GROWTH * 100}% a month</div>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-white/65">
            <Legend color="#e2553f" label="No recovery" dashed />
            <Legend color="#9a9d93" label="Provider retries only" />
            <Legend color="#c6f16b" label="RetryHawk" />
          </div>
        </div>

        <div className={cn("mt-6 h-[300px] transition-opacity duration-700 sm:h-[340px]", inView ? "opacity-100" : "opacity-0")}>
          {inView && (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="savedBand" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#c6f16b" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#c6f16b" stopOpacity={0.08} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="rgba(255,255,255,.07)" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: "rgba(255,255,255,.45)", fontSize: 12 }} />
                <YAxis tickLine={false} axisLine={false} width={64} tick={{ fill: "rgba(255,255,255,.45)", fontSize: 12 }} tickFormatter={(v) => usd(Number(v), true)} />
                <Tooltip content={<ChartTip />} cursor={{ stroke: "rgba(255,255,255,.25)", strokeDasharray: "3 3" }} />
                <Area type="monotone" dataKey="band" stroke="none" fill="url(#savedBand)" isAnimationActive animationDuration={1200} />
                <Line type="monotone" dataKey="none" stroke="#e2553f" strokeWidth={2} strokeDasharray="5 5" dot={false} animationDuration={1400} />
                <Line type="monotone" dataKey="provider" stroke="#9a9d93" strokeWidth={2.5} dot={false} animationDuration={1400} />
                <Line type="monotone" dataKey="retryhawk" stroke="#c6f16b" strokeWidth={3.5} dot={false} activeDot={{ r: 6, stroke: "#11130e", strokeWidth: 3 }} animationDuration={1600} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="mt-3 flex items-center gap-2 text-xs text-white/50">
          <span className="h-3 w-6 rounded-sm bg-revive/30" /> Shaded area: revenue RetryHawk keeps that default retries lose
        </div>

        {/* Why payments fail */}
        <div className="mt-8 border-t border-white/10 pt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-sm font-semibold text-white">Why payments fail, and what we do about each</div>
            <div className="text-xs text-white/45">Typical mix across subscription businesses</div>
          </div>
          <div className="mt-4 flex h-4 overflow-hidden rounded-full">
            {DECLINE_MIX.map((d, i) => (
              <div
                key={d.label}
                title={`${d.label}: ${Math.round(d.share * 100)}%`}
                className="h-full origin-left transition-transform duration-1000"
                style={{ width: `${d.share * 100}%`, background: d.color, transform: inView ? "scaleX(1)" : "scaleX(0)", transitionDelay: `${i * 120}ms` }}
              />
            ))}
          </div>
          <div className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {DECLINE_MIX.map((d) => (
              <div key={d.label} className="flex items-start gap-2.5">
                <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: d.color }} />
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2 text-[13px] text-white">
                    <span className="font-semibold num">{Math.round(d.share * 100)}%</span>
                    <span className="truncate">{d.label}</span>
                  </div>
                  <div className="text-xs text-white/45">{d.action}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="mt-6 text-[11px] leading-relaxed text-white/35">
          Estimate only. Assumes {Math.round(DEFAULT_RATE * 100)}% recovery from provider retries alone and {Math.round(RETRYHAWK_RATE * 100)}% with RetryHawk (beta merchant average, June to November 2026), {GROWTH * 100}% monthly growth and typical seasonal renewal peaks. Your results depend on your customers, prices and markets.
        </p>
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, step, raw, onChange, ticks }: { label: string; value: string; min: number; max: number; step: number; raw: number; onChange: (v: number) => void; ticks: string[] }) {
  const pct = ((raw - min) / (max - min)) * 100;
  return (
    <div className="mt-6">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs font-medium text-white/60">{label}</span>
        <span className="font-display heavy text-[26px] text-white num">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={raw}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-3 h-2 w-full cursor-pointer appearance-none rounded-full accent-[#c6f16b]"
        style={{ background: `linear-gradient(90deg, #c6f16b ${pct}%, rgba(255,255,255,.12) ${pct}%)` }}
      />
      <div className="mt-1.5 flex justify-between text-[10px] text-white/35">
        {ticks.map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
    </div>
  );
}

function Figure({ label, value, tone, big }: { label: string; value: string; tone: string; big?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-[13px] text-white/60">{label}</span>
      <span className={cn("font-semibold num", big ? "text-xl" : "text-base", tone)}>{value}</span>
    </div>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-0.5 w-5 rounded" style={{ background: dashed ? `repeating-linear-gradient(90deg, ${color} 0 5px, transparent 5px 9px)` : color }} />
      {label}
    </span>
  );
}

function ChartTip({ active, payload, label }: { active?: boolean; payload?: { dataKey: string; value: number | [number, number] }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const get = (k: string) => payload.find((p) => p.dataKey === k)?.value as number | undefined;
  const none = get("none") ?? 0;
  const provider = get("provider") ?? 0;
  const hawk = get("retryhawk") ?? 0;
  return (
    <div className="min-w-[220px] rounded-xl border border-white/10 bg-[#1b1f17] px-4 py-3 text-xs text-white shadow-pop">
      <div className="mb-2 font-semibold">Through {label}</div>
      <Row color="#e2553f" label="No recovery" value={none} />
      <Row color="#9a9d93" label="Provider retries only" value={provider} />
      <Row color="#c6f16b" label="RetryHawk" value={hawk} />
      <div className="mt-2 flex justify-between border-t border-white/10 pt-2 font-semibold text-revive">
        <span>RetryHawk keeps extra</span>
        <span className="num">{usd(provider - hawk)}</span>
      </div>
    </div>
  );
}

const Row = ({ color, label, value }: { color: string; label: string; value: number }) => (
  <div className="flex items-center justify-between gap-4 py-0.5">
    <span className="flex items-center gap-2 text-white/70">
      <span className="size-2 rounded-full" style={{ background: color }} />
      {label}
    </span>
    <span className="num">{usd(value)}</span>
  </div>
);
