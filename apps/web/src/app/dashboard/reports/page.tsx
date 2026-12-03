"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { Bars } from "@/components/charts";
import { Button, Card, CardHeader, Segmented, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/client";
import { classifyDecline } from "@/lib/core/declines";
import { COUNTRY, FLAGS, num, pct, usd } from "@/lib/format";

type Row = { key: string; count: number; failed: number; recovered: number; rate: number };
type Reports = {
  byCode: Row[];
  byCountry: Row[];
  byBrand: Row[];
  byChannel: Row[];
  byPlan: Row[];
  monthly: { month: string; failed: number; recovered: number }[];
  timeToRecover: { bucket: string; count: number }[];
  totals: { failed: number; recovered: number; count: number };
};
type Dim = "byCode" | "byCountry" | "byBrand" | "byChannel" | "byPlan";

const LABEL: Record<Dim, string> = { byCode: "Decline code", byCountry: "Country", byBrand: "Card brand", byChannel: "Recovered by", byPlan: "Plan" };

export default function ReportsPage() {
  const { data } = useApi<Reports>("/api/reports");
  const [dim, setDim] = useState<Dim>("byCode");

  const label = (k: string) => {
    if (dim === "byCountry") return `${FLAGS[k] ?? ""} ${COUNTRY[k] ?? k}`;
    if (dim === "byBrand") return k[0].toUpperCase() + k.slice(1);
    if (dim === "byChannel") return k.replace("_", " ").replace(/^\w/, (c) => c.toUpperCase());
    return k;
  };
  const rows = data?.[dim] ?? [];
  const maxFailed = Math.max(1, ...rows.map((r) => r.failed));

  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        title="Reports"
        subtitle="All-time performance across your connected billing providers. Amounts converted to USD."
        actions={
          <a href="/api/reports/export">
            <Button variant="secondary" size="sm" icon={<Download className="size-3.5" />}>
              Export CSV
            </Button>
          </a>
        }
      />

      <div className="mb-4 grid gap-4 md:grid-cols-4">
        {[
          ["Failed volume", data ? usd(data.totals.failed) : null],
          ["Recovered", data ? usd(data.totals.recovered) : null],
          ["Recovery rate (by $)", data ? pct(data.totals.recovered / data.totals.failed) : null],
          ["Failed invoices", data ? num(data.totals.count) : null],
        ].map(([l, v]) => (
          <Card key={l} className="p-4">
            <div className="text-xs text-muted">{l}</div>
            <div className="mt-2 font-display text-[30px] leading-none num">{v ?? <Skeleton className="h-7 w-24" />}</div>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader title="Monthly failed vs recovered" subtitle="By month of failure" />
          <div className="px-3 pb-4">
            {data ? (
              <Bars
                data={data.monthly.map((m) => ({ ...m, month: new Date(m.month + "-01").toLocaleDateString("en-US", { month: "short" }) }))}
                x="month"
                bars={[
                  { key: "failed", color: "#e4e2d9", label: "Failed" },
                  { key: "recovered", color: "#2f7a51", label: "Recovered" },
                ]}
              />
            ) : (
              <Skeleton className="h-60" />
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Time to recover" subtitle="Days from first failure to payment" />
          <div className="px-3 pb-4">
            {data ? <Bars data={data.timeToRecover} x="bucket" bars={[{ key: "count", color: "#a9dc3f", label: "Payments" }]} money={false} /> : <Skeleton className="h-60" />}
          </div>
        </Card>
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="text-[13px] font-semibold">Breakdown</div>
          <Segmented
            value={dim}
            onChange={setDim}
            options={[
              { value: "byCode", label: "Decline code" },
              { value: "byCountry", label: "Country" },
              { value: "byBrand", label: "Card brand" },
              { value: "byChannel", label: "Channel" },
              { value: "byPlan", label: "Plan" },
            ]}
          />
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] tracking-wide text-faint uppercase">
              <th className="py-2.5 pl-5 font-medium">{LABEL[dim]}</th>
              <th className="py-2.5 text-right font-medium">Invoices</th>
              <th className="w-[34%] py-2.5 pl-8 font-medium">Failed vs recovered</th>
              <th className="py-2.5 text-right font-medium">Recovered</th>
              <th className="py-2.5 pr-5 text-right font-medium">Rate</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-b border-line last:border-0 hover:bg-paper/50">
                <td className="py-2.5 pl-5">
                  <div className={dim === "byCode" ? "font-mono text-xs" : ""}>{label(r.key)}</div>
                  {dim === "byCode" && <div className="text-[11px] text-faint">{classifyDecline(r.key).category} · {classifyDecline(r.key).label}</div>}
                </td>
                <td className="num py-2.5 text-right text-muted">{r.count}</td>
                <td className="py-2.5 pl-8">
                  <div className="relative h-2.5 overflow-hidden rounded-full bg-paper-2" style={{ width: `${(r.failed / maxFailed) * 100}%`, minWidth: 24 }}>
                    <div className="absolute inset-y-0 left-0 rounded-full bg-forest-2" style={{ width: `${(r.recovered / Math.max(r.failed, 1)) * 100}%` }} />
                  </div>
                </td>
                <td className="num py-2.5 text-right">
                  {usd(r.recovered)} <span className="text-faint">/ {usd(r.failed)}</span>
                </td>
                <td className="num py-2.5 pr-5 text-right font-semibold">{pct(r.rate, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
