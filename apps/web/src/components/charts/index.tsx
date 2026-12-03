"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { usd } from "@/lib/format";

const tooltipStyle = {
  background: "#13150f",
  border: "none",
  borderRadius: 10,
  color: "#fff",
  fontSize: 12,
  padding: "8px 10px",
  boxShadow: "0 12px 40px -12px rgba(0,0,0,.4)",
};

function TipContent({ active, payload, label, labels }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; labels?: Record<string, string> }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={tooltipStyle}>
      <div className="mb-1 text-[11px] text-white/50">{label ? new Date(label).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="text-white/70">{labels?.[p.name] ?? p.name}</span>
          <span className="num ml-auto pl-4 font-medium">{usd(p.value)}</span>
        </div>
      ))}
    </div>
  );
}

/** Dark-background recovered vs failed area chart for the hero card. */
export function RecoveryArea({ data, height = 220, dark = true }: { data: { date: string; failed: number; recovered: number }[]; height?: number; dark?: boolean }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
        <defs>
          <linearGradient id="gRec" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#c6f16b" stopOpacity={dark ? 0.45 : 0.6} />
            <stop offset="100%" stopColor="#c6f16b" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="gFail" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e2553f" stopOpacity={0.18} />
            <stop offset="100%" stopColor="#e2553f" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke={dark ? "rgba(255,255,255,.06)" : "#ecebe4"} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={40} tickFormatter={(d) => new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" })} />
        <YAxis tickLine={false} axisLine={false} width={56} tickFormatter={(v) => usd(v, true)} />
        <Tooltip content={<TipContent labels={{ recovered: "Recovered", failed: "Failed" }} />} cursor={{ stroke: dark ? "rgba(255,255,255,.2)" : "#d6d3c7" }} />
        <Area type="monotone" dataKey="failed" stroke="#e2553f" strokeWidth={1.5} strokeDasharray="4 4" fill="url(#gFail)" />
        <Area type="monotone" dataKey="recovered" stroke={dark ? "#c6f16b" : "#2f7a51"} strokeWidth={2.2} fill="url(#gRec)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data, height = 170 }: { data: { name: string; value: number; color: string }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="100%" paddingAngle={2} stroke="none" startAngle={90} endAngle={-270}>
          {data.map((d) => (
            <Cell key={d.name} fill={d.color} />
          ))}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: "#fff" }} formatter={(v) => usd(Number(v))} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function Bars({ data, x, bars, height = 240, money = true }: { data: Record<string, unknown>[]; x: string; bars: { key: string; color: string; label: string }[]; height?: number; money?: boolean }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={3}>
        <CartesianGrid vertical={false} stroke="#ecebe4" />
        <XAxis dataKey={x} tickLine={false} axisLine={false} />
        <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v) => (money ? usd(v, true) : String(v))} />
        <Tooltip
          contentStyle={tooltipStyle}
          itemStyle={{ color: "#fff" }}
          labelStyle={{ color: "rgba(255,255,255,.5)", fontSize: 11 }}
          formatter={(v, n) => [money ? usd(Number(v)) : String(v), bars.find((b) => b.key === n)?.label ?? n]}
        />
        {bars.map((b) => (
          <Bar key={b.key} dataKey={b.key} fill={b.color} radius={[5, 5, 0, 0]} maxBarSize={34} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Ring gauge for a 0..1 value. */
export function Ring({ value, size = 64, stroke = 7, color = "#2f7a51", track = "#edebe3" }: { value: number; size?: number; stroke?: number; color?: string; track?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, value))} style={{ transition: "stroke-dashoffset .8s ease" }} />
    </svg>
  );
}

/** Minimal inline sparkline. */
export function Spark({ values, color = "#2f7a51", width = 96, height = 28 }: { values: number[]; color?: string; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * width},${height - ((v - min) / (max - min || 1)) * (height - 4) - 2}`).join(" ");
  return (
    <svg width={width} height={height}>
      <polyline points={pts} fill="none" stroke={color} strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
