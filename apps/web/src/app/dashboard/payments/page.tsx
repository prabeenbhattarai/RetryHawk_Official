"use client";

import { Download, Mail, Pause, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { Avatar, Button, Card, CategoryBadge, EmptyState, Input, Segmented, Select, Skeleton, StatusPill, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, notifyChange, useApi } from "@/lib/client";
import { ago, FLAGS, money, usd } from "@/lib/format";
import type { FailedPayment, ScheduledJob, TimelineEvent } from "@/lib/types";

type Row = Omit<FailedPayment, "events"> & { lastEvent: TimelineEvent; nextJob?: ScheduledJob; usd: number };
type Resp = { counts: Record<string, number>; items: Row[] };

export default function Page() {
  return (
    <Suspense>
      <PaymentsPage />
    </Suspense>
  );
}

function PaymentsPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState(sp.get("status") ?? "all");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState("recent");
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDq(q), 200);
    return () => clearTimeout(t);
  }, [q]);

  const { data, loading, reload } = useApi<Resp>(`/api/payments?status=${status}&category=${category}&sort=${sort}&q=${encodeURIComponent(dq)}`);
  const items = data?.items ?? [];
  const totalUsd = items.reduce((a, p) => a + p.usd, 0);

  async function bulk(action: "pause" | "send_reminder") {
    setBulkBusy(true);
    const ids = [...selected];
    let okCount = 0;
    for (const id of ids) {
      try {
        await api(`/api/payments/${id}`, { json: action === "pause" ? { action } : { action, channel: "email" } });
        okCount++;
      } catch {}
    }
    toast({ kind: "success", title: action === "pause" ? `Paused ${okCount} sequences` : `Sent ${okCount} reminder emails`, body: ids.length - okCount ? `${ids.length - okCount} skipped (not active)` : undefined });
    setSelected(new Set());
    setBulkBusy(false);
    notifyChange();
    reload();
  }

  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        title="Failed payments"
        subtitle="Every failed invoice we're working on, with its decline reason, sequence progress and next scheduled step."
        actions={
          <a href="/api/reports/export">
            <Button variant="secondary" size="sm" icon={<Download className="size-3.5" />}>
              Export CSV
            </Button>
          </a>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented
          value={status}
          onChange={(v) => {
            setStatus(v);
            router.replace(`/dashboard/payments${v === "all" ? "" : `?status=${v}`}`);
          }}
          options={[
            { value: "all", label: "All", count: data?.counts.all },
            { value: "active", label: "In recovery", count: data?.counts.active },
            { value: "recovered", label: "Recovered", count: data?.counts.recovered },
            { value: "lost", label: "Lost", count: data?.counts.lost },
            { value: "paused", label: "Paused", count: data?.counts.paused },
          ]}
        />
        <div className="flex-1" />
        <div className="relative w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-faint" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Customer, email, invoice, code" className="h-8 pl-8 text-[13px]" />
        </div>
        <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 w-40 text-[13px]">
          <option value="all">All decline types</option>
          <option value="SOFT">Soft declines</option>
          <option value="HARD">Hard declines</option>
          <option value="AUTH_REQUIRED">Auth required (SCA)</option>
          <option value="FRAUD">Fraud / lost</option>
          <option value="UNKNOWN">Unknown</option>
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value)} className="h-8 w-36 text-[13px]">
          <option value="recent">Most recent</option>
          <option value="amount">Highest amount</option>
        </Select>
      </div>

      <Card className="overflow-hidden">
        <div className={cn("flex items-center gap-3 border-b border-line px-4 py-2.5 text-xs", selected.size ? "bg-night text-white" : "bg-paper/50 text-muted")}>
          {selected.size ? (
            <>
              <span className="font-medium">{selected.size} selected</span>
              <Button size="xs" variant="dark" icon={<Mail className="size-3" />} loading={bulkBusy} onClick={() => bulk("send_reminder")}>
                Send reminder
              </Button>
              <Button size="xs" variant="dark" icon={<Pause className="size-3" />} loading={bulkBusy} onClick={() => bulk("pause")}>
                Pause sequence
              </Button>
              <button className="ml-auto cursor-pointer text-white/60 hover:text-white" onClick={() => setSelected(new Set())}>
                Clear
              </button>
            </>
          ) : (
            <>
              <SlidersHorizontal className="size-3.5" />
              <span className="num">
                {items.length} payments · {usd(totalUsd / 100)} total
              </span>
              {loading && <span className="ml-auto">Refreshing…</span>}
            </>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-medium tracking-wide text-faint uppercase">
                <th className="w-10 py-2.5 pl-4">
                  <input
                    type="checkbox"
                    className="accent-forest"
                    checked={items.length > 0 && selected.size === items.length}
                    onChange={(e) => setSelected(e.target.checked ? new Set(items.map((i) => i.id)) : new Set())}
                  />
                </th>
                <th className="py-2.5 font-medium">Customer</th>
                <th className="py-2.5 text-right font-medium">Amount</th>
                <th className="py-2.5 pl-6 font-medium">Decline</th>
                <th className="py-2.5 font-medium">Status</th>
                <th className="py-2.5 font-medium">Sequence progress</th>
                <th className="py-2.5 font-medium">Next step</th>
                <th className="py-2.5 pr-4 text-right font-medium">Failed</th>
              </tr>
            </thead>
            <tbody>
              {!data &&
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="border-b border-line">
                    <td colSpan={8} className="px-4 py-3">
                      <Skeleton className="h-6" />
                    </td>
                  </tr>
                ))}
              {items.map((p) => {
                const done = p.jobs.filter((j) => j.status === "done").length;
                return (
                  <tr key={p.id} className={cn("group border-b border-line last:border-0 transition hover:bg-paper/60", selected.has(p.id) && "bg-mint/40")}>
                    <td className="py-2.5 pl-4">
                      <input type="checkbox" className="accent-forest" checked={selected.has(p.id)} onChange={() => toggle(p.id)} />
                    </td>
                    <td className="py-2.5">
                      <Link href={`/dashboard/payments/${p.id}`} className="flex items-center gap-2.5">
                        <Avatar name={p.customer.name} size={30} />
                        <div className="min-w-0">
                          <div className="truncate font-medium group-hover:underline">
                            {p.customer.name} <span className="text-xs">{FLAGS[p.customer.country]}</span>
                          </div>
                          <div className="truncate text-xs text-muted">{p.customer.company ?? p.customer.email}</div>
                        </div>
                      </Link>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="num font-medium">{money(p.amount, p.currency, { cents: true })}</div>
                      <div className="text-[11px] text-faint">{p.plan}</div>
                    </td>
                    <td className="py-2.5 pl-6">
                      <div className="flex items-center gap-1.5">
                        <CategoryBadge category={p.category} />
                        <span className="font-mono text-[11px] text-muted">{p.declineCode}</span>
                      </div>
                    </td>
                    <td className="py-2.5">
                      <div className="flex flex-col items-start gap-1">
                        <StatusPill status={p.status} />
                        {p.pendingReviewId && (
                          <Link href="/dashboard/reviews" className="rounded-full bg-amber px-2 py-0.5 text-[10px] font-semibold text-night">
                            Needs review
                          </Link>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-[3px]">
                        {p.jobs.slice(0, 10).map((j) => (
                          <span
                            key={j.id}
                            title={`${j.label} · ${j.status}`}
                            className={cn(
                              "h-1.5 w-3.5 rounded-full",
                              j.status === "done" ? (p.status === "recovered" ? "bg-forest-2" : "bg-night-2") : j.status === "cancelled" ? "bg-line" : "bg-line-2",
                            )}
                          />
                        ))}
                        <span className="num ml-1.5 text-[11px] text-faint">
                          {done}/{p.jobs.length}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5">
                      {p.status === "recovered" ? (
                        <span className="text-xs text-forest">Recovered via {p.recoveredBy?.replace("_", " ")}</span>
                      ) : p.nextJob && p.status === "active" ? (
                        <div className="text-xs">
                          <div className="text-ink-2">{p.nextJob.label}</div>
                          <div className="text-faint">{ago(p.nextJob.runAt)}</div>
                        </div>
                      ) : (
                        <span className="text-xs text-faint">None</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-right text-xs text-muted">{ago(p.failedAt)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {data && items.length === 0 && <EmptyState icon={<Search className="size-5" />} title="No payments match" body="Try a different status, decline type or search term." />}
        </div>
      </Card>
    </div>
  );
}
