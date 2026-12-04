"use client";

import { ArrowRight, Clock, Settings2, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { ActionPill, AgentDiscussion, ChecksList, LevelBadge, ReviewActions, RiskFactors, RiskMeter } from "@/components/app/decision-view";
import { Avatar, Badge, Card, CardHeader, EmptyState, Segmented, Skeleton, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, notifyChange, useApi } from "@/lib/client";
import { ago, FLAGS, money } from "@/lib/format";
import type { ReviewItem } from "@/lib/types";

type Status = "pending" | "approved" | "rejected" | "expired" | "all";
type Resp = { counts: Record<Status, number>; items: ReviewItem[] };

const STEP_LABEL: Record<string, string> = { retry: "Retry", email: "Email", sms: "SMS", whatsapp: "WhatsApp", final: "Final notice", end: "End of sequence" };

export default function ReviewsPage() {
  const [status, setStatus] = useState<Status>("pending");
  const { data, reload } = useApi<Resp>(`/api/reviews?status=${status}`);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const toast = useToast();

  const items = useMemo(() => data?.items ?? [], [data]);
  useEffect(() => {
    if (items.length && !items.find((i) => i.id === selected)) setSelected(items[0].id);
    if (!items.length) setSelected(null);
  }, [items, selected]);
  const current = items.find((i) => i.id === selected) ?? null;

  async function act(kind: "approve" | "reject", alternative?: number, note?: string) {
    if (!current) return;
    setBusy(kind);
    try {
      const r = await api<{ message: string }>(`/api/reviews/${current.id}`, { json: { action: kind, alternative, note } });
      toast({ kind: "success", title: r.message });
      notifyChange();
      await reload();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        title="Review queue"
        subtitle="Decisions the engine will not make on its own. Nothing here runs until you approve it or choose another option."
        actions={
          <Link href="/dashboard/settings#review-rules" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-[13px] font-medium shadow-card hover:border-line-2">
            <Settings2 className="size-3.5" /> Review rules
          </Link>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={status}
          onChange={(v) => setStatus(v)}
          options={[
            { value: "pending", label: "Waiting for you", count: data?.counts.pending },
            { value: "approved", label: "Approved", count: data?.counts.approved },
            { value: "rejected", label: "Changed", count: data?.counts.rejected },
            { value: "expired", label: "Timed out", count: data?.counts.expired },
            { value: "all", label: "All", count: data?.counts.all },
          ]}
        />
        <span className="inline-flex items-center gap-1.5 text-xs text-muted">
          <ShieldCheck className="size-3.5 text-forest" /> Card network limits and consent rules are enforced before anything reaches this queue.
        </span>
      </div>

      {!data ? (
        <div className="grid gap-4 lg:grid-cols-[380px_1fr]">
          <Skeleton className="h-[520px]" />
          <Skeleton className="h-[520px]" />
        </div>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Sparkles className="size-5" />}
            title={status === "pending" ? "Nothing needs your attention" : "Nothing here yet"}
            body={status === "pending" ? "Every recent decision was safe enough for the engine to make on its own." : "Decided reviews will show up here."}
          />
        </Card>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[380px_1fr]">
          {/* List */}
          <Card className="overflow-hidden">
            <ul className="thin-scroll max-h-[calc(100vh-240px)] divide-y divide-line overflow-y-auto">
              {items.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(r.id)}
                    className={cn("flex w-full cursor-pointer gap-3 px-4 py-3.5 text-left transition", selected === r.id ? "bg-paper" : "hover:bg-paper/60")}
                  >
                    <RiskMeter score={r.decision.risk.score} level={r.decision.risk.level} size={46} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-semibold">{r.customer.name}</span>
                        <span className="ml-auto text-[13px] font-semibold num">{money(r.amount, r.currency, { cents: true })}</span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted">{r.decision.approveLabel}</div>
                      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-faint">
                        {r.status === "pending" ? (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3" /> {ago(r.createdAt)}
                          </span>
                        ) : (
                          <Badge tone={r.status === "approved" ? "green" : r.status === "rejected" ? "iris" : "neutral"}>{r.status === "rejected" ? "Changed" : r.status}</Badge>
                        )}
                        <span className="truncate">{r.decision.approvalReasons[0]?.split(".")[0]}</span>
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          {/* Detail */}
          {current && <ReviewDetail key={current.id} r={current} busy={busy} onApprove={(note) => act("approve", undefined, note)} onReject={(i, note) => act("reject", i, note)} />}
        </div>
      )}
    </div>
  );
}

function ReviewDetail({ r, busy, onApprove, onReject }: { r: ReviewItem; busy: "approve" | "reject" | null; onApprove: (note?: string) => void; onReject: (alt: number, note?: string) => void }) {
  const d = r.decision;
  const [openedAt] = useState(() => Date.now());
  const hoursLeft = Math.max(0, Math.round((new Date(r.expiresAt).getTime() - openedAt) / 3_600_000));
  const fallback = d.alternatives.find((a) => a.safe);
  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-4 border-b border-line p-5">
          <Avatar name={r.customer.name} size={44} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Link href={`/dashboard/payments/${r.paymentId}`} className="text-[16px] font-semibold hover:underline">
                {r.customer.name}
              </Link>
              <span>{FLAGS[r.customer.country]}</span>
              <LevelBadge level={d.risk.level} />
            </div>
            <div className="text-xs text-muted">
              {r.customer.company ?? r.customer.email} · {r.plan} · <span className="font-mono">{r.declineCode}</span>
            </div>
          </div>
          <div className="text-right">
            <div className="font-display heavy text-[34px] leading-none num">{money(r.amount, r.currency, { cents: true })}</div>
            {r.currency !== "USD" && <div className="text-xs text-muted">≈ ${r.amountUsd.toLocaleString()}</div>}
          </div>
        </div>

        <div className="grid gap-5 p-5 md:grid-cols-[1fr_auto_1fr] md:items-center">
          <div>
            <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-faint uppercase">The sequence wanted</div>
            <div className="text-[14px] font-medium">
              {STEP_LABEL[d.proposed.kind]}: {d.proposed.label}
            </div>
          </div>
          <ArrowRight className="hidden size-5 text-faint md:block" />
          <div>
            <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-faint uppercase">The engine suggests</div>
            <ActionPill action={d.action} />
            <p className="mt-1.5 text-[13px] text-ink-2">{d.summary}</p>
          </div>
        </div>

        <div className="mx-5 mb-5 rounded-2xl border border-amber/30 bg-amber-soft p-4">
          <div className="text-[13px] font-semibold text-[#8a5a0c]">Why this needs you</div>
          <ul className="mt-2 space-y-1.5 text-[13px] text-ink-2">
            {d.approvalReasons.map((reason) => (
              <li key={reason} className="flex gap-2">
                <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber" />
                {reason}
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-line bg-paper/50 p-5">
          {r.status === "pending" ? (
            <>
              <ReviewActions decision={d} busy={busy} onApprove={onApprove} onReject={onReject} />
              {fallback && (
                <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
                  <Clock className="size-3.5" /> If nobody answers in {hoursLeft} hours, the engine will: {fallback.label.toLowerCase()}. It never charges or cancels on a timeout.
                </p>
              )}
            </>
          ) : (
            <div className="text-[13px]">
              <span className="font-semibold">{r.status === "approved" ? "Approved" : r.status === "rejected" ? "Changed" : "Timed out"}</span> by {r.decidedBy} {r.decidedAt && ago(r.decidedAt)}.
              <div className="mt-1 text-muted">Result: {r.resolution}</div>
              {r.note && <div className="mt-1 text-muted">Note: {r.note}</div>}
            </div>
          )}
        </div>
      </Card>

      {d.transcript && d.transcript.length > 0 && (
        <Card>
          <CardHeader title="How the agents decided" subtitle={`${new Set(d.transcript.map((m) => m.from)).size} agents, ${d.transcript.length} messages${d.decidedBy ? ` · winning proposal from ${d.decidedBy}` : ""}`} />
          <div className="px-5 pb-5">
            <AgentDiscussion transcript={d.transcript} />
          </div>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader title="Risk" subtitle={`Score ${d.risk.score} of 100 · ${Math.round(d.confidence * 100)}% confident`} action={<RiskMeter score={d.risk.score} level={d.risk.level} size={56} />} />
          <div className="px-5 pb-5">
            <RiskFactors decision={d} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Every check the engine ran" subtitle={`Engine version ${d.version}`} />
          <div className="px-5 pb-3">
            <ChecksList checks={d.checks} compact />
          </div>
        </Card>
      </div>
    </div>
  );
}
