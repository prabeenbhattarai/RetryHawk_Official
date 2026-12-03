"use client";

import {
  ArrowRight, CalendarClock, Check, CircleDollarSign, CreditCard, ExternalLink, FastForward, FlaskConical, RotateCcw, ScanSearch, ShieldCheck, Webhook, Zap,
} from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { PageHeader } from "@/components/app/shell";
import { STEP_COLOR, STEP_ICON, Timeline } from "@/components/app/timeline";
import { Badge, Button, Card, CardHeader, CategoryBadge, EmptyState, Field, Input, Segmented, Select, Switch, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, notifyChange } from "@/lib/client";
import { CATEGORY_META, DECLINE_CODES, classifyDecline, type DeclineInfo } from "@/lib/core/declines";
import { ago, dateTime, money } from "@/lib/format";
import type { DeclineCategory, FailedPayment, ReviewItem, Sequence } from "@/lib/types";
import { ActionPill, ReviewActions, RiskMeter } from "@/components/app/decision-view";

type Detail = FailedPayment & { sequence: { id: string; name: string; endAction: string } | null; decline: DeclineInfo; pendingReview: ReviewItem | null };
type SimResult = { payment: Detail; eventId: string; latency: number; sequence: Sequence; decline: DeclineInfo; duplicateIgnored: boolean };

const GROUPS: DeclineCategory[] = ["SOFT", "HARD", "AUTH_REQUIRED", "FRAUD"];

export default function SimulatorPage() {
  const toast = useToast();
  const [code, setCode] = useState("insufficient_funds");
  const [amount, setAmount] = useState("149");
  const [currency, setCurrency] = useState("USD");
  const [name, setName] = useState("Sam Taylor");
  const [dupe, setDupe] = useState(true);
  const [outcome, setOutcome] = useState<"auto" | "success" | "fail">("auto");
  const [sim, setSim] = useState<SimResult | null>(null);
  const [payment, setPayment] = useState<Detail | null>(null);
  const [stage, setStage] = useState(-1);
  const [busy, setBusy] = useState<string | null>(null);

  const info = classifyDecline(code);

  async function fire() {
    setBusy("fire");
    setSim(null);
    setPayment(null);
    setStage(0);
    try {
      const r = await api<SimResult>("/api/simulate", { json: { declineCode: code, amount: Number(amount) || 49, currency, customerName: name || undefined, duplicate: dupe } });
      setSim(r);
      for (let i = 1; i <= 4; i++) {
        await new Promise((res) => setTimeout(res, 420));
        setStage(i);
      }
      setPayment(r.payment);
      notifyChange();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
      setStage(-1);
    } finally {
      setBusy(null);
    }
  }

  async function act(body: Record<string, unknown>, key: string) {
    if (!payment) return;
    setBusy(key);
    try {
      const r = await api<{ message: string; payment: Detail }>(`/api/payments/${payment.id}`, { json: body });
      setPayment(r.payment);
      if (r.payment.status !== "active") setStage(5);
      toast({ kind: r.payment.status === "recovered" ? "success" : "info", title: r.message });
      notifyChange();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function review(kind: "approve" | "reject", alternative?: number, note?: string) {
    if (!payment?.pendingReview) return;
    setBusy(kind);
    try {
      const r = await api<{ message: string; payment: Detail }>(`/api/reviews/${payment.pendingReview.id}`, { json: { action: kind, alternative, note } });
      setPayment(r.payment);
      if (r.payment.status !== "active" && r.payment.status !== "paused") setStage(5);
      toast({ kind: "success", title: r.message });
      notifyChange();
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function reset() {
    setBusy("reset");
    await api("/api/dev/reset", { json: {} });
    setSim(null);
    setPayment(null);
    setStage(-1);
    notifyChange();
    toast({ kind: "success", title: "Demo data reseeded" });
    setBusy(null);
  }

  const next = payment?.jobs.find((j) => j.status === "scheduled");
  const finished = payment && payment.status !== "active" && payment.status !== "paused";

  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1.5">
            <FlaskConical className="size-3.5" /> Test mode · nothing is charged or sent
          </span>
        }
        title="Flow simulator"
        subtitle="Fire a fake Stripe webhook and walk a failed payment through each stage of the recovery engine: ingest, classify, plan, retry, message and recover."
        actions={
          <Button variant="secondary" size="sm" icon={<RotateCcw className="size-3.5" />} loading={busy === "reset"} onClick={reset}>
            Reset demo data
          </Button>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
        {/* Config */}
        <Card className="h-fit">
          <CardHeader title="1 · Compose the failure" subtitle="What Stripe will send to /webhooks/stripe" />
          <div className="space-y-4 px-5 pb-5">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Customer" className="col-span-2">
                <Input value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Amount">
                <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
              </Field>
              <Field label="Currency">
                <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                  {["USD", "AUD", "EUR", "GBP", "INR", "CAD"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <div>
              <div className="mb-2 text-xs font-medium text-ink-2">Decline code</div>
              <div className="space-y-2.5">
                {GROUPS.map((g) => (
                  <div key={g}>
                    <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-faint uppercase">
                      <span className={cn("size-1.5 rounded-full", CATEGORY_META[g].dot)} /> {CATEGORY_META[g].label}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {DECLINE_CODES.filter((c) => classifyDecline(c).category === g).map((c) => (
                        <button
                          key={c}
                          onClick={() => setCode(c)}
                          className={cn(
                            "cursor-pointer rounded-md border px-2 py-1 font-mono text-[11px] transition",
                            code === c ? "border-ink bg-night text-white" : "border-line bg-surface text-ink-2 hover:border-line-2",
                          )}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-paper px-3 py-2.5">
              <div>
                <div className="text-xs font-medium">Deliver webhook twice</div>
                <div className="text-[11px] text-muted">Shows idempotent ingest. The second copy is ignored.</div>
              </div>
              <Switch checked={dupe} onChange={setDupe} />
            </div>
            <Button variant="revive" size="lg" className="w-full" icon={<Zap className="size-4" />} loading={busy === "fire"} onClick={fire}>
              Fire invoice.payment_failed
            </Button>
          </div>
        </Card>

        <div className="space-y-4">
          {/* Pipeline */}
          <Card className="dots overflow-hidden">
            <CardHeader title="2 · Watch the pipeline" subtitle="Each stage lights up as the engine processes the event" />
            <div className="grid grid-cols-2 gap-3 px-5 pb-5 md:grid-cols-5">
              <Stage n={0} stage={stage} icon={<Webhook />} title="Webhook" body={sim ? <span className="font-mono">{sim.eventId.slice(0, 16)}…</span> : "Stripe → RetryHawk"} />
              <Stage
                n={1}
                stage={stage}
                icon={<ShieldCheck />}
                title="Ingest"
                body={sim ? <>Signature ✓ · {sim.latency}ms{sim.duplicateIgnored && <><br />Duplicate ignored ✓</>}</> : "Verify, dedupe, queue"}
              />
              <Stage n={2} stage={stage} icon={<ScanSearch />} title="Classify" body={sim ? <><CategoryBadge category={sim.decline.category} /> <span className="ml-1">{sim.decline.label}</span></> : "Decline → category"} />
              <Stage n={3} stage={stage} icon={<CalendarClock />} title="Plan" body={sim ? <>{sim.sequence.name}<br />{sim.payment.jobs.length} steps scheduled</> : "Pick sequence"} />
              <Stage
                n={4}
                stage={stage}
                icon={<CircleDollarSign />}
                title="Outcome"
                done={stage >= 5}
                body={payment ? (payment.status === "recovered" ? <span className="font-medium text-forest">Recovered via {payment.recoveredBy?.replace("_", " ")}</span> : payment.status === "lost" ? <span className="text-ember">Lost, end action applied</span> : "Executing steps…") : "Recover or end"}
              />
            </div>
            {sim && (
              <div className="mx-5 mb-5 rounded-xl border border-line bg-surface p-3 text-xs text-ink-2">
                <span className="font-medium">Why this plan?</span> {sim.decline.advice} {!sim.decline.retry && "Retry steps from the sequence were skipped automatically."}
              </div>
            )}
          </Card>

          {/* Execute */}
          {!payment ? (
            <Card>
              <EmptyState icon={<FlaskConical className="size-5" />} title="No simulation running" body="Compose a failure on the left and fire the webhook. You’ll then be able to fast-forward through every scheduled step." />
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
              <Card className="h-fit">
                <CardHeader
                  title="3 · Fast-forward time"
                  subtitle="Run scheduled steps now instead of waiting days"
                  action={<Badge tone={payment.status === "recovered" ? "green" : payment.status === "lost" ? "red" : "amber"} dot>{payment.status === "active" ? "In recovery" : payment.status}</Badge>}
                />
                <div className="space-y-3 px-5 pb-5">
                  <div>
                    <div className="mb-1.5 text-xs font-medium text-ink-2">Outcome of next step</div>
                    <Segmented value={outcome} onChange={setOutcome} options={[{ value: "auto", label: "Engine decides" }, { value: "success", label: "Force success" }, { value: "fail", label: "Force fail" }]} />
                  </div>
                  <ul className="space-y-1">
                    {payment.jobs.map((j) => (
                      <li key={j.id} className={cn("flex items-center gap-3 rounded-lg px-2 py-1.5", j.id === next?.id && !finished && "bg-amber-soft/60 ring-1 ring-amber/30")}>
                        <span className={cn("grid size-7 place-items-center rounded-lg [&_svg]:size-3.5", j.status === "cancelled" ? "bg-paper-2 text-faint" : STEP_COLOR[j.type])}>{STEP_ICON[j.type]}</span>
                        <div className="min-w-0 flex-1">
                          <div className={cn("truncate text-[13px]", j.status === "cancelled" && "text-faint line-through")}>{j.label}</div>
                          <div className="text-[11px] text-faint">{dateTime(j.runAt)} · {ago(j.runAt)}</div>
                        </div>
                        {j.status === "done" && <Check className="size-3.5 text-forest" />}
                        {j.id === next?.id && !finished && <span className="text-[10px] font-semibold text-amber">NEXT</span>}
                      </li>
                    ))}
                  </ul>
                  {payment.pendingReview && (
                    <div className="rounded-2xl border border-amber/40 bg-amber-soft/60 p-4">
                      <div className="flex items-start gap-3">
                        <RiskMeter score={payment.pendingReview.decision.risk.score} level={payment.pendingReview.decision.risk.level} size={48} />
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-semibold">The engine stopped and is asking you</div>
                          <div className="mt-1"><ActionPill action={payment.pendingReview.decision.action} /></div>
                        </div>
                      </div>
                      <ul className="mt-3 space-y-1 text-xs text-ink-2">
                        {payment.pendingReview.decision.approvalReasons.map((r) => (
                          <li key={r}>• {r}</li>
                        ))}
                      </ul>
                      <div className="mt-3">
                        <ReviewActions decision={payment.pendingReview.decision} busy={busy === "approve" || busy === "reject" ? busy : null} onApprove={(n) => review("approve", undefined, n)} onReject={(i, n) => review("reject", i, n)} compact />
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <Button
                      variant="primary"
                      icon={<FastForward className="size-4" />}
                      disabled={!!finished || !!payment.pendingReview || payment.status === "paused"}
                      loading={busy === "next"}
                      onClick={() => act({ action: "run_next", outcome: outcome === "auto" ? undefined : outcome }, "next")}
                    >
                      {next ? "Run next step" : "End sequence"}
                    </Button>
                    <Button variant="secondary" icon={<CreditCard className="size-4" />} disabled={!!finished} loading={busy === "card"} onClick={() => act({ action: "card_updated" }, "card")}>
                      Customer updates card
                    </Button>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                    <a href={`/update/${payment.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted hover:text-ink">
                      Open customer’s card-update page <ExternalLink className="size-3" />
                    </a>
                    <Link href={`/dashboard/payments/${payment.id}`} className="inline-flex items-center gap-1 font-medium text-ink hover:underline">
                      Full payment view <ArrowRight className="size-3" />
                    </Link>
                  </div>
                </div>
              </Card>
              <Card>
                <CardHeader title="Live timeline" subtitle={`${payment.customer.name} · ${money(payment.amount, payment.currency, { cents: true })}`} />
                <div className="thin-scroll max-h-[560px] overflow-y-auto px-5">
                  <Timeline events={[...payment.events].reverse()} />
                </div>
              </Card>
            </div>
          )}
        </div>
      </div>
      <p className="mt-6 text-center text-xs text-faint">
        Selected code <span className="font-mono">{code}</span> is classified <b>{info.category}</b>. {info.advice}
      </p>
    </div>
  );
}

function Stage({ n, stage, icon, title, body, done }: { n: number; stage: number; icon: ReactNode; title: string; body: ReactNode; done?: boolean }) {
  const active = stage === n;
  const passed = stage > n || done;
  return (
    <div
      className={cn(
        "relative rounded-xl border p-3 transition-all duration-500",
        passed ? "border-forest/20 bg-mint" : active ? "border-ink bg-night text-white shadow-pop" : "border-line bg-surface/80 text-muted",
      )}
    >
      <div className="flex items-center gap-2">
        <span className={cn("grid size-7 place-items-center rounded-lg [&_svg]:size-3.5", passed ? "bg-forest text-revive" : active ? "bg-revive text-ink" : "bg-paper-2")}>{passed ? <Check /> : icon}</span>
        <span className={cn("text-[13px] font-semibold", passed && "text-forest")}>{title}</span>
      </div>
      <div className={cn("mt-2 text-[11px] leading-snug", passed ? "text-forest/80" : active ? "text-white/70" : "text-faint")}>{body}</div>
      {active && <span className="absolute top-3 right-3 size-2 animate-pulse-dot rounded-full bg-revive" />}
    </div>
  );
}
