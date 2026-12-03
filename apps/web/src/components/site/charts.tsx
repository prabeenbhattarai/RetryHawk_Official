"use client";

import { cn } from "@/lib/cn";
import { useInView } from "./motion";

// Hand-built SVG charts for the marketing site. They draw themselves in
// when scrolled into view (see .draw / .bar / .hbar in globals.css).

type Pt = [number, number];

export function smooth(pts: Pt[]) {
  if (!pts.length) return "";
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d;
}

const toPts = (vals: number[], w: number, h: number, max: number, pad = 8): Pt[] =>
  vals.map((v, i) => [(i / (vals.length - 1)) * w, h - pad - (v / max) * (h - pad * 2)]);

/* ------------------------------ Hero live chart ----------------------------- */
const REC = [8, 12, 10, 18, 16, 24, 21, 30, 27, 36, 33, 41, 38, 47, 52, 49, 58, 62, 57, 68, 72, 70, 79, 84, 81, 90, 95, 93, 102, 110];
const FAIL = [30, 34, 28, 40, 35, 44, 38, 47, 42, 50, 44, 52, 47, 55, 58, 51, 60, 63, 56, 64, 66, 60, 69, 72, 65, 74, 77, 70, 79, 82];

export function HeroChart({ className }: { className?: string }) {
  const { ref, inView } = useInView<SVGSVGElement>(0.15);
  const W = 640, H = 280, max = 120;
  const rec = toPts(REC, W, H, max);
  const fail = toPts(FAIL, W, H, max);
  const recD = smooth(rec);
  const last = rec[rec.length - 1];
  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className={cn("w-full overflow-visible", className)}>
      <defs>
        <linearGradient id="heroArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c6f16b" stopOpacity=".55" />
          <stop offset="100%" stopColor="#c6f16b" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((g) => (
        <line key={g} x1="0" x2={W} y1={H * g} y2={H * g} stroke="rgba(255,255,255,.07)" strokeDasharray="2 6" />
      ))}
      <path d={`${recD} L${W},${H} L0,${H}Z`} fill="url(#heroArea)" className={cn("fade-fill", inView && "in")} />
      <path d={smooth(fail)} pathLength={1} fill="none" stroke="#e2553f" strokeWidth="2" strokeDasharray="1" className={cn("draw", inView && "in")} style={{ opacity: 0.7 }} />
      <path d={recD} pathLength={1} fill="none" stroke="#c6f16b" strokeWidth="4" strokeLinecap="round" className={cn("draw", inView && "in")} />
      <g className={cn("fade-fill", inView && "in")} style={{ transitionDelay: "2s" }}>
        <circle cx={last[0]} cy={last[1]} r="14" fill="#c6f16b" className="ping-soft" style={{ transformOrigin: `${last[0]}px ${last[1]}px` }} />
        <circle cx={last[0]} cy={last[1]} r="7" fill="#c6f16b" stroke="#13150f" strokeWidth="3" />
      </g>
    </svg>
  );
}

/* ------------------------------- Leak bar chart ----------------------------- */
const SEASON = [0.92, 0.88, 1.04, 0.97, 1.0, 1.08, 0.95, 1.02, 1.1, 0.98, 1.05, 1.15];
export function LeakBars({ mrr }: { mrr: number }) {
  const { ref, inView } = useInView(0.15);
  const months = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
  const lost = SEASON.map((s) => mrr * 0.09 * s);
  const max = Math.max(...lost) * 1.1;
  return (
    <div ref={ref} className="flex items-end gap-2 sm:gap-3">
      {lost.map((l, i) => {
        const rec = l * 0.62;
        return (
          <div key={i} className="flex flex-1 flex-col items-center gap-2">
            <div className="relative flex w-full items-end justify-center" style={{ height: 240 }}>
              <div
                className={cn("bar absolute bottom-0 w-full rounded-t-[999px] bg-ember/25", inView && "in")}
                style={{ height: `${(l / max) * 100}%`, transition: `height .6s cubic-bezier(.2,.8,.2,1), transform 1s cubic-bezier(.2,.8,.2,1) ${i * 60}ms` }}
              />
              <div
                className={cn("bar absolute bottom-0 w-[62%] rounded-t-[999px] bg-revive", inView && "in")}
                style={{ height: `${(rec / max) * 100}%`, transition: `height .6s cubic-bezier(.2,.8,.2,1), transform 1s cubic-bezier(.2,.8,.2,1) ${200 + i * 60}ms` }}
              />
            </div>
            <span className="text-[11px] font-semibold text-white/40">{months[i]}</span>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------ Payday heatmap ------------------------------ */
// Success probability of an insufficient-funds retry by day of month.
const P = Array.from({ length: 31 }, (_, i) => {
  const d = i + 1;
  const near = (x: number) => Math.exp(-Math.pow(d - x, 2) / 3.2);
  return Math.min(1, 0.14 + 0.78 * Math.max(near(1), near(15), near(31), near(30) * 0.9));
});
export function PaydayHeatmap() {
  const { ref, inView } = useInView(0.15);
  const W = 620, H = 120;
  const pts = toPts(P, W, H, 1, 10);
  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} className="mb-4 w-full overflow-visible">
        <path d={`${smooth(pts)} L${W},${H} L0,${H}Z`} fill="#1d5b3a" opacity=".08" className={cn("fade-fill", inView && "in")} />
        <path d={smooth(pts)} pathLength={1} fill="none" stroke="#1d5b3a" strokeWidth="3" className={cn("draw", inView && "in")} />
        {[1, 15, 30].map((d) => (
          <g key={d} className={cn("fade-fill", inView && "in")} style={{ transitionDelay: "1.6s" }}>
            <circle cx={pts[d - 1][0]} cy={pts[d - 1][1]} r="7" fill="#c6f16b" stroke="#1d5b3a" strokeWidth="3" />
          </g>
        ))}
      </svg>
      <div className="grid grid-cols-[repeat(31,minmax(0,1fr))] gap-1">
        {P.map((p, i) => (
          <div
            key={i}
            title={`Day ${i + 1}: ${Math.round(p * 100)}% success`}
            className={cn("aspect-[1/2.2] rounded-full transition-all duration-700", inView ? "opacity-100" : "translate-y-3 opacity-0")}
            style={{ background: p > 0.6 ? "#c6f16b" : `rgba(29,91,58,${0.12 + p * 0.8})`, transitionDelay: `${i * 25}ms` }}
          />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] font-semibold text-muted">
        <span>1st</span>
        <span>15th</span>
        <span>31st</span>
      </div>
    </div>
  );
}

/* -------------------------------- Radial donut ------------------------------ */
export function DeclineRings({ data }: { data: { label: string; value: number; color: string }[] }) {
  const { ref, inView } = useInView<SVGSVGElement>(0.15);
  return (
    <svg ref={ref} viewBox="0 0 240 240" className="w-full max-w-[360px]">
      {data.map((d, i) => {
        const r = 104 - i * 22;
        return (
          <g key={d.label} transform="rotate(-90 120 120)">
            <circle cx="120" cy="120" r={r} fill="none" stroke="#13150f" strokeOpacity=".06" strokeWidth="14" />
            <circle
              cx="120" cy="120" r={r} fill="none" stroke={d.color} strokeWidth="14" strokeLinecap="round" pathLength={1}
              strokeDasharray="1" strokeDashoffset={inView ? 1 - d.value : 1}
              style={{ opacity: inView ? 1 : 0, transition: `stroke-dashoffset 1.8s cubic-bezier(.6,.05,.2,1) ${i * 180}ms, opacity .3s ${i * 180}ms` }}
            />
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------- Channel bars ------------------------------- */
export function ChannelBars({ data }: { data: { label: string; value: number; color: string }[] }) {
  const { ref, inView } = useInView(0.15);
  const max = Math.max(...data.map((d) => d.value));
  return (
    <div ref={ref} className="space-y-4">
      {data.map((d, i) => (
        <div key={d.label}>
          <div className="mb-1.5 flex items-baseline justify-between">
            <span className="text-sm font-semibold">{d.label}</span>
            <span className="font-display text-2xl num">{d.value}%</span>
          </div>
          <div className="h-5 overflow-hidden rounded-full bg-ink/[.06]">
            <div className={cn("hbar h-full rounded-full", inView && "in")} style={{ width: `${(d.value / max) * 100}%`, background: d.color, transitionDelay: `${i * 140}ms` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------ Comparison chart ---------------------------- */
const DEF = [0, 9, 15, 19, 22, 25, 27, 29, 30, 31, 32, 33, 34, 35, 35, 36, 36, 37, 37, 38, 38, 38];
const RH = [0, 14, 26, 35, 42, 48, 53, 57, 60, 62, 64, 65, 66, 67, 68, 69, 70, 70, 71, 71, 72, 72];
export function CompareChart() {
  const { ref, inView } = useInView<SVGSVGElement>(0.15);
  const W = 720, H = 320, max = 80;
  const a = toPts(DEF, W, H, max, 14), b = toPts(RH, W, H, max, 14);
  const gap = `${smooth(b)} L${a.slice().reverse().map((p) => `${p[0]},${p[1]}`).join(" L")}Z`;
  const lb = b[b.length - 1], la = a[a.length - 1];
  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible">
      <defs>
        <linearGradient id="gapFill" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#c6f16b" stopOpacity=".05" />
          <stop offset="100%" stopColor="#c6f16b" stopOpacity=".5" />
        </linearGradient>
      </defs>
      {[20, 40, 60, 80].map((v) => {
        const y = H - 14 - (v / max) * (H - 28);
        return (
          <g key={v}>
            <line x1="0" x2={W} y1={y} y2={y} stroke="#13150f" strokeOpacity=".07" strokeDasharray="3 6" />
            <text x={W + 8} y={y + 4} fontSize="12" fill="#9a9d93">{v}%</text>
          </g>
        );
      })}
      <path d={gap} fill="url(#gapFill)" className={cn("fade-fill", inView && "in")} />
      <path d={smooth(a)} pathLength={1} fill="none" stroke="#9a9d93" strokeWidth="3" strokeDasharray="1" className={cn("draw", inView && "in")} />
      <path d={smooth(b)} pathLength={1} fill="none" stroke="#1d5b3a" strokeWidth="5" strokeLinecap="round" className={cn("draw", inView && "in")} />
      <g className={cn("fade-fill", inView && "in")} style={{ transitionDelay: "2s" }}>
        <circle cx={lb[0]} cy={lb[1]} r="8" fill="#c6f16b" stroke="#1d5b3a" strokeWidth="3" />
        <circle cx={la[0]} cy={la[1]} r="6" fill="#fff" stroke="#9a9d93" strokeWidth="3" />
      </g>
    </svg>
  );
}

/* ------------------------------ Tiny sparkline ------------------------------ */
export function MiniSpark({ values, color = "#c6f16b", className }: { values: number[]; color?: string; className?: string }) {
  const { ref, inView } = useInView<SVGSVGElement>(0.15);
  const W = 120, H = 40;
  const pts = toPts(values, W, H, Math.max(...values), 4);
  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className={cn("overflow-visible", className)}>
      <path d={smooth(pts)} pathLength={1} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" className={cn("draw", inView && "in")} />
    </svg>
  );
}
