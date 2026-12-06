"use client";

import {
  ArrowLeft, Check, CheckCircle2, ChevronDown, Copy, ExternalLink, FastForward, Mail, MessageCircle, MessageSquare, Pause, Play, RefreshCw, Send, ShieldCheck, ShieldX, XCircle,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { STEP_COLOR, STEP_ICON, Timeline } from "@/components/app/timeline";
import { Avatar, Badge, Button, Card, CardBrand, CardHeader, CategoryBadge, Input, Modal, Skeleton, StatusPill, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, notifyChange, useApi } from "@/lib/client";
import type { DeclineInfo } from "@retryhawk/core";
import { CATEGORY_META } from "@retryhawk/core";
import { COUNTRY, FLAGS, ago, dateTime, money, usd } from "@/lib/format";
import type { FailedPayment, ReviewItem } from "@/lib/types";
import type { Decision } from "@retryhawk/core";
import { ActionPill, AgentDiscussion, ChecksList, LevelBadge, ReviewActions, RiskFactors, RiskMeter } from "@/components/app/decision-view";

type Detail = FailedPayment & { sequence: { id: string; name: string; endAction: string } | null; decline: DeclineInfo; usd: number; pendingReview: ReviewItem | null };

export default function PaymentDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: p, setData, error } = useApi<Detail>(`/api/payments/${id}`);
  const preview = useApi<{ decision: Decision; job: { label: string; runAt: string } | null }>(`/api/payments/${id}/decision`);
  const [reviewBusy, setReviewBusy] = useState<"approve" | "reject" | null>(null);
  const [showChecks, setShowChecks] = useState(false);

  async function review(kind: "approve" | "reject", alternative?: number, note?: string) {
    if (!p?.pendingReview) return;
    setReviewBusy(kind);
    try {
      const r = await api<{ message: string; payment: Detail }>(`/api/reviews/${p.pendingReview.id}`, { json: { action: kind, alternative, note } });
      setData(r.payment);
      preview.reload();
      toast({ kind: "success", title: r.message });
      notifyChange();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setReviewBusy(null);
    }
  }
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [remindOpen, setRemindOpen] = useState(false);
  const [confirm, setConfirm] = useState<null | "cancel" | "mark_recovered">(null);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: MouseEvent) => menuRef.current && !menuRef.current.contains(e.target as Node) && setRemindOpen(false);
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  async function act(body: Record<string, unknown>, key: string) {
    setBusy(key);
    try {
      const r = await api<{ message: string; payment: Detail }>(`/api/payments/${id}`, { json: body });
      setData(r.payment);
      preview.reload();
      const good = r.payment.status === "recovered";
      toast({ kind: good ? "success" : "info", title: r.message });
      notifyChange();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setBusy(null);
      setRemindOpen(false);
    }
  }

  if (error) return <div className="p-10 text-center text-sm text-muted">{error}</div>;
  if (!p)
    return (
      <div className="mx-auto max-w-[1280px] space-y-4">
        <Skeleton className="h-24" />
        <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <Skeleton className="h-[520px]" />
          <Skeleton className="h-[520px]" />
        </div>
      </div>
    );

  const open = p.status === "active" || p.status === "paused";
  const upcoming = p.jobs.filter((j) => j.status === "scheduled");
  const updateUrl = typeof window !== "undefined" ? `${window.location.origin}/update/${p.id}` : `/update/${p.id}`;
  const cat = CATEGORY_META[p.category];

  return (
    <div className="mx-auto max-w-[1280px]">
      <Link href="/dashboard/payments" className="mb-4 inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> Failed payments
      </Link>

      {/* Header */}
      <Card className="mb-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-5 p-5">
          <Avatar name={p.customer.name} size={52} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{p.customer.name}</h1>
              <StatusPill status={p.status} />
              <CategoryBadge category={p.category} />
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted">
              <span>{p.customer.email}</span>
              <span className="font-mono">{p.invoiceId}</span>
              <span>Failed {ago(p.failedAt)}</span>
              <span className="inline-flex items-center gap-1">
                <span className="size-1.5 rounded-full bg-[#635bff]" /> Stripe
              </span>
            </div>
          </div>
          <div className="text-right">
            <div className={cn("font-display text-[40px] leading-none num", p.status === "recovered" ? "text-forest" : "text-ink")}>{money(p.amount, p.currency, { cents: true })}</div>
            <div className="mt-1 text-xs text-muted">
              {p.plan}
              {p.currency !== "USD" && <> · ≈ {usd(p.usd / 100)}</>}
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-paper/50 px-5 py-3">
          {open ? (
            <>
              <Button
                size="sm"
                variant="primary"
                icon={<RefreshCw className="size-3.5" />}
                loading={busy === "retry"}
                disabled={!p.decline.retry}
                title={p.decline.retry ? "Attempt the charge now via invoices.pay" : "Blind retries are blocked for this decline type"}
                onClick={() => act({ action: "retry_now" }, "retry")}
              >
                Retry now
              </Button>
              <Button size="sm" variant="secondary" icon={<FastForward className="size-3.5" />} loading={busy === "next"} disabled={!upcoming.length || p.status === "paused"} onClick={() => act({ action: "run_next" }, "next")}>
                Run next step
              </Button>
              <div className="relative" ref={menuRef}>
                <Button size="sm" variant="secondary" icon={<Send className="size-3.5" />} loading={busy === "remind"} onClick={() => setRemindOpen((o) => !o)}>
                  Send reminder <ChevronDown className="size-3 opacity-60" />
                </Button>
                {remindOpen && (
                  <div className="absolute top-10 left-0 z-20 w-52 animate-fade-up rounded-xl border border-line bg-surface p-1 shadow-pop">
                    {(
                      [
                        ["email", "Email", <Mail key="e" />],
                        ["sms", "SMS", <MessageSquare key="s" />],
                        ["whatsapp", "WhatsApp", <MessageCircle key="w" />],
                      ] as const
                    ).map(([ch, label, icon]) => (
                      <button key={ch} onClick={() => act({ action: "send_reminder", channel: ch }, "remind")} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] hover:bg-paper-2 [&_svg]:size-3.5 [&_svg]:text-muted">
                        {icon} {label} with update link
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {p.status === "paused" ? (
                <Button size="sm" variant="secondary" icon={<Play className="size-3.5" />} loading={busy === "resume"} onClick={() => act({ action: "resume" }, "resume")}>
                  Resume
                </Button>
              ) : (
                <Button size="sm" variant="ghost" icon={<Pause className="size-3.5" />} loading={busy === "pause"} onClick={() => act({ action: "pause" }, "pause")}>
                  Pause
                </Button>
              )}
              <div className="flex-1" />
              <Button size="sm" variant="ghost" icon={<CheckCircle2 className="size-3.5" />} onClick={() => setConfirm("mark_recovered")}>
                Mark recovered
              </Button>
              <Button size="sm" variant="danger" icon={<XCircle className="size-3.5" />} onClick={() => setConfirm("cancel")}>
                Stop recovery
              </Button>
            </>
          ) : (
            <div className="flex w-full items-center gap-2 text-[13px]">
              {p.status === "recovered" ? (
                <>
                  <CheckCircle2 className="size-4 text-forest" />
                  <span>
                    Recovered <b className="num">{money(p.recoveredAmount ?? p.amount, p.currency, { cents: true })}</b> {p.recoveredAt && ago(p.recoveredAt)} via{" "}
                    <b>{p.recoveredBy?.replace("_", " ")}</b> after {p.attempts} retries and {p.messagesSent} messages.
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="size-4 text-ember" />
                  <span>Sequence ended without recovery. End action applied: {p.sequence?.endAction}.</span>
                </>
              )}
            </div>
          )}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader title="Recovery timeline" subtitle={`${p.events.length} events · ${upcoming.length} upcoming`} />
          <div className="px-5 pt-1">
            <Timeline events={p.events} upcoming={open ? upcoming : []} />
          </div>
          <form
            className="flex gap-2 border-t border-line px-5 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              act({ action: "note", text: note.trim() }, "note").then(() => setNote(""));
            }}
          >
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add an internal note (e.g. spoke to customer, paying Friday)" className="h-8 text-[13px]" />
            <Button size="sm" variant="secondary" loading={busy === "note"}>
              Add note
            </Button>
          </form>
        </Card>

        <div className="space-y-4">
          {p.pendingReview && (
            <Card className="border-amber/40 ring-4 ring-amber/10">
              <CardHeader
                title="Waiting for your review"
                subtitle={`Raised ${new Date(p.pendingReview.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
                action={<RiskMeter score={p.pendingReview.decision.risk.score} level={p.pendingReview.decision.risk.level} size={52} />}
              />
              <div className="space-y-3 px-5 pb-5">
                <ActionPill action={p.pendingReview.decision.action} />
                {p.pendingReview.decision.transcript && (
                  <details className="group rounded-xl border border-line bg-paper/60 px-3 py-2">
                    <summary className="cursor-pointer text-xs font-medium text-muted group-open:mb-2">How the agents decided</summary>
                    <AgentDiscussion transcript={p.pendingReview.decision.transcript} compact />
                  </details>
                )}
                <ul className="space-y-1.5 text-[13px] text-ink-2">
                  {p.pendingReview.decision.approvalReasons.map((r) => (
                    <li key={r} className="flex gap-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber" />
                      {r}
                    </li>
                  ))}
                </ul>
                <ReviewActions decision={p.pendingReview.decision} busy={reviewBusy} onApprove={(note) => review("approve", undefined, note)} onReject={(i, note) => review("reject", i, note)} compact />
              </div>
            </Card>
          )}

          {open && !p.pendingReview && preview.data && (
            <Card>
              <CardHeader
                title="Next decision"
                subtitle={preview.data.job ? `If “${preview.data.job.label}” ran now` : "If the sequence ended now"}
                action={<LevelBadge level={preview.data.decision.risk.level} />}
              />
              <div className="space-y-3 px-5 pb-4">
                <div className="flex items-center gap-2">
                  <ActionPill action={preview.data.decision.action} />
                  {preview.data.decision.requiresApproval && <span className="text-xs font-medium text-[#8a5a0c]">Will ask you first</span>}
                </div>
                <p className="text-[13px] text-ink-2">{preview.data.decision.summary}</p>
                {preview.data.decision.requiresApproval && <p className="text-xs text-muted">{preview.data.decision.approvalReasons[0]}</p>}
                <button type="button" onClick={() => setShowChecks((s) => !s)} className="cursor-pointer text-xs font-medium text-muted hover:text-ink">
                  {showChecks ? "Hide" : "Show"} how the agents decided ({preview.data.decision.transcript?.length ?? 0} messages, {preview.data.decision.checks.length} checks)
                </button>
                {showChecks && (
                  <div className="space-y-4">
                    <AgentDiscussion transcript={preview.data.decision.transcript} compact />
                    <ChecksList checks={preview.data.decision.checks} compact />
                    <RiskFactors decision={preview.data.decision} />
                  </div>
                )}
              </div>
            </Card>
          )}

          <Card>
            <CardHeader title="Decline analysis" />
            <div className="space-y-3 px-5 pb-5">
              <div className="flex items-center gap-3 rounded-xl bg-paper p-3">
                <span className={cn("grid size-9 place-items-center rounded-lg", cat.tone)}>{p.decline.retry ? <ShieldCheck className="size-4" /> : <ShieldX className="size-4" />}</span>
                <div className="min-w-0">
                  <div className="text-[13px] font-medium">{p.decline.label}</div>
                  <div className="font-mono text-[11px] text-muted">{p.declineCode} → {p.category}</div>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-ink-2">{p.decline.advice}</p>
              <p className="text-xs leading-relaxed text-muted">{cat.description}</p>
              <div className="flex gap-2">
                <Badge tone={p.decline.retry ? "green" : "red"}>{p.decline.retry ? "Retries allowed" : "No blind retries"}</Badge>
                {p.declineCode === "insufficient_funds" && <Badge tone="iris">Payday-aware</Badge>}
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Recovery plan"
              subtitle={p.sequence ? <Link href={`/dashboard/sequences/${p.sequence.id}`} className="hover:underline">{p.sequence.name} →</Link> : undefined}
            />
            <ul className="px-3 pb-3">
              {p.jobs.map((j) => (
                <li key={j.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5">
                  <span className={cn("grid size-7 place-items-center rounded-lg [&_svg]:size-3.5", j.status === "cancelled" ? "bg-paper-2 text-faint" : STEP_COLOR[j.type])}>{STEP_ICON[j.type]}</span>
                  <div className="min-w-0 flex-1">
                    <div className={cn("truncate text-[13px]", j.status === "cancelled" && "text-faint line-through")}>{j.label}</div>
                    <div className="text-[11px] text-faint">{dateTime(j.runAt)}</div>
                  </div>
                  {j.status === "done" ? <Check className="size-3.5 text-forest" /> : j.status === "scheduled" ? <span className="text-[10px] font-medium text-amber">{ago(j.runAt)}</span> : <span className="text-[10px] text-faint">skipped</span>}
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Card-update link" subtitle="Hosted by the Stripe Billing Portal. Card data never touches RetryHawk." />
            <div className="space-y-2 px-5 pb-5">
              <div className="flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2 font-mono text-[11px] text-ink-2">
                <span className="flex-1 truncate">{updateUrl}</span>
                <button
                  className="cursor-pointer text-muted hover:text-ink"
                  onClick={() => {
                    navigator.clipboard.writeText(updateUrl);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? <Check className="size-3.5 text-forest" /> : <Copy className="size-3.5" />}
                </button>
              </div>
              <a href={`/update/${p.id}`} target="_blank" rel="noreferrer">
                <Button size="sm" variant="secondary" className="w-full" icon={<ExternalLink className="size-3.5" />}>
                  Open as customer
                </Button>
              </a>
            </div>
          </Card>

          <Card>
            <CardHeader title="Customer" />
            <dl className="grid grid-cols-[110px_1fr] gap-y-2 px-5 pb-5 text-xs">
              <dt className="text-muted">Company</dt>
              <dd>{p.customer.company ?? "Not provided"}</dd>
              <dt className="text-muted">Phone</dt>
              <dd className="num">{p.customer.phone}</dd>
              <dt className="text-muted">Location</dt>
              <dd>
                {FLAGS[p.customer.country]} {COUNTRY[p.customer.country] ?? p.customer.country}
              </dd>
              <dt className="text-muted">Timezone</dt>
              <dd>{p.customer.timezone}</dd>
              <dt className="text-muted">Locale</dt>
              <dd>{p.customer.locale}</dd>
              <dt className="text-muted">Payday pattern</dt>
              <dd title={p.customer.payday ? `Learned from ${p.customer.payday.strong} payment${p.customer.payday.strong === 1 ? "" : "s"} that went through after a retry or by hand, and ${p.customer.payday.weak} that went through first time.` : undefined}>
                {p.customer.payday ? (
                  <>
                    {p.customer.payday.summary.replace(/^usually has money/, "Usually has money")}
                    <span className="block text-[11px] text-faint">
                      {p.customer.payday.personal ? "Used for retry timing" : "Still learning, blended with the country pattern"} · {p.customer.payday.strong + p.customer.payday.weak} payments
                    </span>
                  </>
                ) : (
                  <span className="text-muted">Country pattern (not enough history yet)</span>
                )}
              </dd>
              <dt className="text-muted">Lifetime value</dt>
              <dd className="num font-medium">{usd(p.customer.ltv / 100)}</dd>
              <dt className="text-muted">Card on file</dt>
              <dd className="flex items-center gap-2">
                <CardBrand brand={p.card.brand} last4={p.card.last4} />
                <span className="text-faint">
                  {String(p.card.expMonth).padStart(2, "0")}/{String(p.card.expYear).slice(2)}
                </span>
              </dd>
            </dl>
          </Card>
        </div>
      </div>

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm === "cancel" ? "Stop recovering this payment?" : "Mark as recovered?"}
        subtitle={
          confirm === "cancel"
            ? `All scheduled retries and messages will be cancelled and the end action (${p.sequence?.endAction}) applied.`
            : "Use this if the customer paid outside your billing provider. Remaining steps will be cancelled."
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Keep going
            </Button>
            <Button
              variant={confirm === "cancel" ? "danger" : "primary"}
              loading={busy === confirm}
              onClick={async () => {
                const c = confirm!;
                await act({ action: c }, c);
                setConfirm(null);
              }}
            >
              {confirm === "cancel" ? "Stop recovery" : "Mark recovered"}
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted">
          {p.customer.name} · {money(p.amount, p.currency, { cents: true })} · {p.invoiceId}
        </p>
      </Modal>
    </div>
  );
}
