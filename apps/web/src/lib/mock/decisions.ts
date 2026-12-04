import "server-only";
import { decide } from "@retryhawk/core";
import type { Alternative, Decision, DecisionContext, StepKind } from "@retryhawk/core";
import { executeJob, markLost, markRecovered, uid } from "./sim-engine";
import type { FailedPayment, ReviewItem, ScheduledJob, StepType } from "../types";
import { audit, state as db, toUsd } from "./state";

// Glue between the pure decision engine and the in-memory store.
// The real worker will follow exactly the same flow:
//   build context -> decide -> (run | defer | skip | hold | send for review)

const HOUR = 3_600_000;

const kindOf = (t: StepType): StepKind => (t === "final" ? "final" : t);

export function contextFor(p: FailedPayment, step: { kind: StepKind; label: string; runAt: Date; source: "sequence" | "manual"; smart?: boolean }, now: Date): DecisionContext {
  const d = db();
  const seq = d.sequences.find((s) => s.id === p.sequenceId);
  const since = now.getTime() - 30 * 24 * HOUR;
  const retries30d = p.events.filter((e) => e.type === "retry" && new Date(e.at).getTime() >= since).length;
  return {
    now,
    step,
    invoice: {
      status: p.status === "recovered" ? "paid" : "open",
      amount: p.amount,
      currency: p.currency,
      amountUsd: toUsd(p.amount, p.currency) / 100,
      declineCode: p.declineCode,
      networkAdvice: p.networkAdvice ?? null,
      amountChangedSinceFailure: p.amountChangedSinceFailure,
      failedAt: new Date(p.failedAt),
    },
    subscription: { status: p.subscriptionStatus ?? "past_due", endAction: seq?.endAction ?? "cancel" },
    customer: {
      country: p.customer.country,
      timezone: p.customer.timezone,
      ltvUsd: p.customer.ltv / 100,
      tenureMonths: p.customer.tenureMonths ?? 12,
      priorFailures12m: p.customer.priorFailures12m ?? 0,
      openDispute: !!p.customer.openDispute,
      doNotContact: !!p.customer.doNotContact,
      consent: p.customer.consent ?? { email: true, sms: !!p.customer.phone, whatsapp: false },
    },
    card: { brand: p.card.brand, funding: p.card.funding ?? "credit", expMonth: p.card.expMonth, expYear: p.card.expYear },
    history: { retriesLast30d: retries30d, messagesSent: p.messagesSent },
    merchant: { retryMode: d.settings.retry.mode, providerRetriesEnabled: d.settings.retry.providerRetriesDetected, policy: d.settings.reviewPolicy },
  };
}

/** Decide what to do with a scheduled job (or the end of the sequence). */
export function decideStep(p: FailedPayment, job: ScheduledJob | null, source: "sequence" | "manual", now: Date, manualKind?: StepKind): Decision {
  const step = job
    ? { kind: manualKind ?? kindOf(job.type), label: job.label, runAt: new Date(job.runAt), source, smart: (job.deferrals ?? 0) > 0 ? false : job.smart }
    : { kind: manualKind ?? ("end" as StepKind), label: manualKind ? "Manual action" : "End of sequence", runAt: now, source };
  const decision = decide(contextFor(p, step, now));
  p.lastDecision = decision;
  return decision;
}

const ACTION_TITLE: Record<Decision["action"], string> = {
  retry: "Retry approved by engine",
  message: "Reminder approved by engine",
  card_update_link: "Switched to a card update link",
  auth_link: "Switched to an authentication link",
  defer: "Rescheduled",
  skip_step: "Step skipped",
  hold: "Payment held",
  end_sequence: "Recovery ended",
  stop: "Nothing to do",
};

function logDecision(p: FailedPayment, d: Decision, at: Date) {
  // Keep the timeline readable: only log when the engine changed something.
  const changed = !(d.action === "retry" && d.proposed.kind === "retry") && !(d.action === "message" && d.proposed.kind !== "retry" && d.proposed.kind !== "end");
  if (!changed && !d.requiresApproval) return;
  p.events.push({
    id: uid("ev"),
    at: at.toISOString(),
    type: "decision",
    title: d.requiresApproval ? `Needs owner review: ${d.approveLabel.toLowerCase()}` : ACTION_TITLE[d.action],
    detail: `${d.summary} Risk ${d.risk.score} (${d.risk.level}).`,
    result: d.requiresApproval ? "warning" : "info",
    actor: "Decision engine",
  });
}

export interface ApplyResult {
  message: string;
  recovered: boolean;
}

/** Carry out a decision. Used for engine decisions and for owner approvals. */
export function applyDecision(
  p: FailedPayment,
  d: Pick<Decision, "action" | "channel" | "runAt" | "endAction" | "summary">,
  job: ScheduledJob | null,
  opts: { actor: string; now: Date; outcome?: "success" | "fail" },
): ApplyResult {
  const store = db();
  const seq = store.sequences.find((s) => s.id === p.sequenceId);
  const { now, actor } = opts;
  switch (d.action) {
    case "stop":
      for (const j of p.jobs) if (j.status === "scheduled") j.status = "cancelled";
      return { message: d.summary, recovered: false };
    case "defer": {
      if (job) {
        job.runAt = d.runAt;
        job.deferrals = (job.deferrals ?? 0) + 1;
        p.jobs.sort((a, b) => a.runAt.localeCompare(b.runAt));
      }
      return { message: d.summary, recovered: false };
    }
    case "skip_step":
      if (job) job.status = "cancelled";
      return { message: d.summary, recovered: false };
    case "hold":
      p.status = "paused";
      p.events.push({ id: uid("ev"), at: now.toISOString(), type: "paused", title: "Sequence paused", detail: d.summary, result: "warning", actor });
      return { message: d.summary, recovered: false };
    case "end_sequence":
      markLost(p, now, d.endAction ?? seq?.endAction ?? "cancel");
      return { message: d.summary, recovered: false };
    case "retry": {
      const j = job ?? pushJob(p, { type: "retry", label: "Manual retry", now });
      j.type = "retry";
      const r = executeJob(p, j, store.rng, now, opts.outcome);
      if (actor !== "Engine") r.events[0].actor = actor;
      p.events.push(...r.events);
      if (r.recovered) markRecovered(p, new Date(now.getTime() + 1000), "retry");
      return { message: r.recovered ? "Retry succeeded. Payment recovered." : "Retry declined by the issuer.", recovered: r.recovered };
    }
    case "message":
    case "card_update_link":
    case "auth_link": {
      const channel = d.channel ?? "email";
      const label = d.action === "card_update_link" ? "Card update link" : d.action === "auth_link" ? "Authentication link" : undefined;
      const j = job ?? pushJob(p, { type: channel, label: label ?? "Manual reminder", now });
      j.type = channel;
      if (label && !j.label.toLowerCase().includes(label.toLowerCase())) j.label = `${label} (${j.label})`;
      const r = executeJob(p, j, store.rng, now, opts.outcome);
      if (actor !== "Engine") r.events[0].actor = actor;
      p.events.push(...r.events);
      if (r.recovered) markRecovered(p, new Date(now.getTime() + 1000), r.channel ?? channel);
      return { message: r.recovered ? "The customer updated their card and paid." : `Sent by ${channel === "sms" ? "SMS" : channel === "whatsapp" ? "WhatsApp" : "email"}.`, recovered: r.recovered };
    }
  }
}

function pushJob(p: FailedPayment, o: { type: ScheduledJob["type"]; label: string; now: Date }): ScheduledJob {
  const j: ScheduledJob = { id: uid("job"), runAt: o.now.toISOString(), type: o.type, label: o.label, status: "scheduled" };
  p.jobs.push(j);
  return j;
}

/** Run the decision engine for the next step and act on it, or queue it for the owner. */
export function runNextStep(p: FailedPayment, opts: { now?: Date; outcome?: "success" | "fail" } = {}): { message: string; review?: ReviewItem } {
  const pending = p.pendingReviewId && db().reviews.find((r) => r.id === p.pendingReviewId && r.status === "pending");
  if (pending) throw new Error("This payment is waiting for your review. Approve or reject it in the review queue first.");
  const job = p.jobs.filter((j) => j.status === "scheduled").sort((a, b) => a.runAt.localeCompare(b.runAt))[0] ?? null;
  // Simulated clock: a scheduled step runs at its own time.
  const now = opts.now ?? (job ? new Date(job.runAt) : new Date());
  const d = decideStep(p, job, "sequence", now);
  logDecision(p, d, now);
  if (d.requiresApproval) {
    const review = createReview(p, d, job, new Date());
    return { message: "Held for your review. See the review queue.", review };
  }
  const r = applyDecision(p, d, job, { actor: "Engine", now, outcome: opts.outcome });
  return { message: d.action === "retry" || d.action === "message" ? r.message : `${d.summary}${r.recovered ? " Payment recovered." : ""}` };
}

export function createReview(p: FailedPayment, d: Decision, job: ScheduledJob | null, at: Date): ReviewItem {
  const store = db();
  const review: ReviewItem = {
    id: uid("rv"),
    paymentId: p.id,
    jobId: job?.id,
    createdAt: at.toISOString(),
    expiresAt: new Date(at.getTime() + store.settings.reviewPolicy.reviewTimeoutHours * HOUR).toISOString(),
    status: "pending",
    decision: d,
    customer: { name: p.customer.name, email: p.customer.email, company: p.customer.company, country: p.customer.country },
    plan: p.plan,
    amount: p.amount,
    currency: p.currency,
    amountUsd: toUsd(p.amount, p.currency) / 100,
    declineCode: p.declineCode,
  };
  store.reviews.unshift(review);
  p.pendingReviewId = review.id;
  if (job) job.awaitingReview = review.id;
  p.events.push({ id: uid("ev"), at: at.toISOString(), type: "review", title: "Sent to the owner for review", detail: d.approvalReasons[0], result: "warning", actor: "Decision engine" });
  audit("Decision engine", "review.requested", "failed_payment", p.id, d.approveLabel);
  return review;
}

function closeReview(r: ReviewItem, p: FailedPayment, status: ReviewItem["status"], by: string, resolution: string, note?: string) {
  r.status = status;
  r.decidedAt = new Date().toISOString();
  r.decidedBy = by;
  r.resolution = resolution;
  r.note = note;
  p.pendingReviewId = undefined;
  const job = r.jobId ? p.jobs.find((j) => j.id === r.jobId) : null;
  if (job) job.awaitingReview = undefined;
  return job ?? null;
}

export function approveReview(id: string, by: string, note?: string) {
  const store = db();
  const r = store.reviews.find((x) => x.id === id);
  if (!r) throw new Error("Review not found");
  if (r.status !== "pending") throw new Error(`This review was already ${r.status}.`);
  const p = store.payments.find((x) => x.id === r.paymentId)!;
  const job = closeReview(r, p, "approved", by, r.decision.approveLabel, note);
  const now = new Date();
  p.events.push({ id: uid("ev"), at: now.toISOString(), type: "review", title: `Approved by ${by}: ${r.decision.approveLabel.toLowerCase()}`, detail: note, result: "success", actor: by });
  if (p.status === "recovered" || p.status === "lost") return { message: "Approved, but the payment was already closed, so nothing ran.", review: r };
  if (p.status === "paused" && r.decision.action !== "hold") p.status = "active";
  const res = applyDecision(p, r.decision, job, { actor: by, now });
  audit(by, "review.approved", "failed_payment", p.id, r.decision.approveLabel);
  return { message: `Approved. ${res.message}`, review: r };
}

export function rejectReview(id: string, by: string, alternativeIndex?: number, note?: string) {
  const store = db();
  const r = store.reviews.find((x) => x.id === id);
  if (!r) throw new Error("Review not found");
  if (r.status !== "pending") throw new Error(`This review was already ${r.status}.`);
  const alt = r.decision.alternatives[alternativeIndex ?? -1] ?? r.decision.alternatives.find((a) => a.safe);
  const p = store.payments.find((x) => x.id === r.paymentId)!;
  const job = closeReview(r, p, "rejected", by, alt?.label ?? "Rejected with no action", note);
  const now = new Date();
  p.events.push({ id: uid("ev"), at: now.toISOString(), type: "review", title: `Rejected by ${by}`, detail: alt ? `Instead: ${alt.label}.${note ? ` Note: ${note}` : ""}` : note, result: "info", actor: by });
  audit(by, "review.rejected", "failed_payment", p.id, alt?.label);
  if (!alt || p.status === "recovered" || p.status === "lost") return { message: "Rejected.", review: r };
  const res = applyDecision(p, fromAlternative(alt, now), job, { actor: by, now });
  return { message: res.message === alt.label ? `Rejected. Instead: ${alt.label}.` : `Rejected. Instead: ${alt.label}. ${res.message}`, review: r };
}

function fromAlternative(a: Alternative, now: Date) {
  return {
    action: a.action,
    channel: a.channel,
    endAction: a.endAction,
    runAt: new Date(now.getTime() + (a.deferHours ?? 0) * HOUR).toISOString(),
    summary: a.label,
  };
}

/** Reviews nobody answered fall back to the safest alternative. Never to a charge or a cancellation. */
export function expireReviews(now = new Date()) {
  const store = db();
  for (const r of store.reviews) {
    if (r.status !== "pending" || new Date(r.expiresAt) > now) continue;
    const p = store.payments.find((x) => x.id === r.paymentId);
    if (!p) continue;
    const alt = r.decision.alternatives.find((a) => a.safe);
    const job = closeReview(r, p, "expired", "Engine (timeout)", alt ? `No answer in time: ${alt.label}` : "No answer in time", undefined);
    p.events.push({ id: uid("ev"), at: now.toISOString(), type: "review", title: "Review timed out", detail: alt ? `Applied the safest option: ${alt.label}.` : "No action taken.", result: "warning", actor: "Decision engine" });
    if (alt && p.status !== "recovered" && p.status !== "lost") applyDecision(p, fromAlternative(alt, now), job, { actor: "Engine", now });
  }
}

/* -------------------------------- Demo data -------------------------------- */

/** Make a handful of realistic risky situations and queue them, so the review screen isn't empty. */
export function seedReviews() {
  const store = db();
  const active = store.payments.filter((p) => p.status === "active" && p.jobs.some((j) => j.status === "scheduled"));
  const used = new Set<string>();
  const take = (pred: (p: FailedPayment) => boolean) => {
    const p = active.find((x) => !used.has(x.id) && pred(x));
    if (p) used.add(p.id);
    return p;
  };
  const nextJob = (p: FailedPayment) => p.jobs.filter((j) => j.status === "scheduled").sort((a, b) => a.runAt.localeCompare(b.runAt))[0];
  const usd = (p: FailedPayment) => toUsd(p.amount, p.currency) / 100;

  const scenarios: [string, (p: FailedPayment) => boolean, (p: FailedPayment) => void, boolean?][] = [
    ["dispute", () => true, (p) => (p.customer.openDispute = true)],
    ["high value retry", (p) => p.category === "SOFT" && nextJob(p)?.type === "retry", (p) => { if (usd(p) < 300) { p.amount = 39900; p.currency = "USD"; p.plan = "Business · monthly"; } p.declineCode = "insufficient_funds"; }],
    ["unknown code", (p) => p.category === "SOFT" && nextJob(p)?.type === "retry", (p) => { p.declineCode = "issuer_unavailable_91"; p.category = "UNKNOWN"; }],
    ["stolen high value", () => true, (p) => { p.declineCode = "stolen_card"; p.category = "FRAUD"; p.amount = 59900; p.currency = "USD"; p.plan = "Business · annual"; }],
    ["asked to cancel", (p) => p.category === "SOFT" && nextJob(p)?.type === "retry", (p) => { p.subscriptionStatus = "cancel_at_period_end"; p.declineCode = "generic_decline"; }],
    ["amount changed", (p) => p.category === "SOFT" && nextJob(p)?.type === "retry", (p) => { p.amountChangedSinceFailure = true; p.declineCode = "do_not_honor"; }],
    ["cancel loyal customer", (p) => store.sequences.find((q) => q.id === p.sequenceId)?.endAction === "cancel" && p.attempts + p.messagesSent > 0, (p) => { p.customer.ltv = 840000; p.customer.tenureMonths = 31; }, true],
  ];

  let hoursAgo = 2;
  for (const [, pred, mutate, end] of scenarios) {
    const p = take(pred);
    if (!p) continue;
    mutate(p);
    const job = end ? null : nextJob(p);
    let d: Decision | null = null;
    for (let i = 0; i < 4; i++) {
      const at = job ? new Date(job.runAt) : new Date();
      d = decideStep(p, job, "sequence", at);
      if (d.action !== "defer" || !job) break;
      job.runAt = d.runAt; // let timing settle, then decide again
      job.deferrals = (job.deferrals ?? 0) + 1;
    }
    if (d?.requiresApproval) {
      createReview(p, d, job, new Date(Date.now() - hoursAgo * HOUR));
      hoursAgo += 5;
    }
  }

  // A little history so the "decided" tabs have something in them
  const closed = store.payments.filter((p) => p.status === "recovered").slice(3, 6);
  closed.forEach((p, i) => {
    const d = decideStep(p, null, "sequence", new Date(p.failedAt));
    const r: ReviewItem = {
      id: uid("rv"), paymentId: p.id, createdAt: new Date(new Date(p.failedAt).getTime() + 2 * HOUR).toISOString(),
      expiresAt: new Date(new Date(p.failedAt).getTime() + 50 * HOUR).toISOString(), status: i === 2 ? "rejected" : "approved",
      decision: { ...d, transcript: undefined, requiresApproval: true, action: "retry", approveLabel: `Approve retry of $${usd(p)}`, approvalReasons: [`This retry would charge $${usd(p)}, above your review threshold.`], summary: `Retry the charge of $${usd(p)} now.` },
      customer: { name: p.customer.name, email: p.customer.email, company: p.customer.company, country: p.customer.country },
      plan: p.plan, amount: p.amount, currency: p.currency, amountUsd: usd(p), declineCode: p.declineCode,
      decidedAt: new Date(new Date(p.failedAt).getTime() + 5 * HOUR).toISOString(), decidedBy: i === 1 ? "Maya Chen" : "Alex Rivera",
      resolution: i === 2 ? "Send a card update email instead" : `Approve retry of $${usd(p)}`,
    };
    store.reviews.push(r);
  });
}
