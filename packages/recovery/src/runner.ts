import { randomUUID } from "node:crypto";
import { chooseTemplate, classifyDecline, decide, renderTemplate, type Alternative, type Decision, type StepKind } from "@retryhawk/core";
import { prisma, type Prisma } from "@retryhawk/db";
import { decisionContextFrom } from "./context";

import { updateLinkFor } from "./links";
import { renderMessage, renderShort, sendMessage, type Channel, type MessageKind } from "./messaging";
import { applyEndAction, payInvoice } from "./stripe-actions";
import { byPriority, stepsUsedThisHour } from "./priority";
import { assertCanSpend, chargeCredits } from "./credits";
import { recordSuccessFee } from "./fees";
import { readPolicy, readSettings } from "./settings";

// The recovery runner.
//
//   claim due invoices (one worker per invoice, via a lease)
//     -> load everything the engine needs
//     -> decide()
//     -> act: retry in Stripe, send a reminder, reschedule, skip, hold, end
//        or queue a review for the owner
//     -> record every step on the payment's timeline
//
// The same code runs from the worker process and from the cron route.

const LEASE_MS = 5 * 60_000;

const DAY = 86_400_000;
const json = (v: unknown) => v as Prisma.InputJsonValue;

export interface RunSummary {
  asOf: string;
  claimed: number;
  expiredReviews: number;
  results: { paymentId: string; outcome: string }[];
}

/** Process every invoice with a due step. Safe to run from several workers at once. */
export async function runDue(opts: { asOf?: Date; limit?: number; workerId?: string; simulate?: boolean } = {}): Promise<RunSummary> {
  const asOf = opts.asOf ?? new Date();
  const workerId = opts.workerId ?? `w_${randomUUID().slice(0, 8)}`;
  const expiredReviews = await expireReviews(asOf);
  const ids = await claimDue(workerId, asOf, opts.limit ?? 25);
  const results: RunSummary["results"] = [];
  for (const id of ids) {
    try {
      results.push({ paymentId: id, outcome: await runNextStep(id, { asOf, onlyIfDue: true, simulate: opts.simulate }) });
    } catch (e) {
      results.push({ paymentId: id, outcome: `error: ${e instanceof Error ? e.message : String(e)}` });
      console.error("[retryhawk:runner]", id, e);
    } finally {
      await prisma().failedPayment.updateMany({ where: { id, lockedBy: workerId }, data: { lockedBy: null, lockedUntil: null } });
    }
  }
  return { asOf: asOf.toISOString(), claimed: ids.length, expiredReviews, results };
}

/**
 * Lease invoices that have work: a due step, or no steps left (time to end).
 *
 * Each company gets a limited number of steps per hour (Merchant.stepsPerHour), and
 * when more is due than fits, the most valuable work goes first (see priority.ts).
 * The rest stays due and is picked up in later runs, still in priority order.
 * FOR UPDATE SKIP LOCKED means two workers never get the same invoice.
 */
async function claimDue(workerId: string, asOf: Date, limit: number): Promise<string[]> {
  // Columns are "timestamp without time zone" holding UTC. Every comparison
  // is done in explicit UTC; the database session's own time zone must never
  // leak in, or leases would look expired and two workers could share an invoice.
  const asOfIso = asOf.toISOString();
  const leaseSeconds = LEASE_MS / 1000;
  const candidates = await prisma().$queryRaw<{ id: string; merchantId: string; amountMinor: number; currency: string; declineCategory: string; failedAt: Date; stepsPerHour: number }[]>`
    SELECT f.id, f."merchantId", f."amountMinor", f.currency, f."declineCategory"::text AS "declineCategory", f."failedAt", m."stepsPerHour"
    FROM "FailedPayment" f
    JOIN "Merchant" m ON m.id = f."merchantId"
    WHERE f.status = 'active'
      -- Nothing runs for an account that's been disconnected (here or from Stripe),
      -- and only the payment's own account counts: another connected account never runs it.
      AND EXISTS (SELECT 1 FROM "Connection" c WHERE c."merchantId" = f."merchantId" AND c.provider = f.provider AND c."externalAccountId" = f."accountId" AND c.status = 'active')
      -- Nor for a company still in practice mode: steps are planned, not run, until the owner starts recovery.
      AND m."dryRun" = false
      -- Recovery runs on a paid plan (or trial) with credits left.
      AND m."subscriptionStatus" IN ('active', 'trialing')
      AND m."creditBalance" > 0
      AND (f."lockedUntil" IS NULL OR f."lockedUntil" < (now() AT TIME ZONE 'UTC'))
      AND NOT EXISTS (SELECT 1 FROM "Review" r WHERE r."failedPaymentId" = f.id AND r.status = 'pending')
      AND (
        EXISTS (
          SELECT 1 FROM "ScheduledJob" j
          WHERE j."failedPaymentId" = f.id AND j.status = 'scheduled'
            AND j."runAt" <= (${asOfIso}::timestamptz AT TIME ZONE 'UTC')
        )
        OR (
          NOT EXISTS (SELECT 1 FROM "ScheduledJob" j WHERE j."failedPaymentId" = f.id AND j.status = 'scheduled')
          AND (f."nextDecisionAt" IS NULL OR f."nextDecisionAt" <= (${asOfIso}::timestamptz AT TIME ZONE 'UTC'))
        )
      )
    LIMIT 2000`;

  // Per company: what's left of this hour's allowance, filled highest priority first.
  const byMerchant = new Map<string, typeof candidates>();
  for (const c of candidates) byMerchant.set(c.merchantId, [...(byMerchant.get(c.merchantId) ?? []), c]);
  const chosen: string[] = [];
  for (const [merchantId, list] of byMerchant) {
    const allowed = Math.max(0, (list[0]?.stepsPerHour ?? 5) - (await stepsUsedThisHour(merchantId)));
    list.sort((a, b) => byPriority({ ...a, failedAt: new Date(a.failedAt) }, { ...b, failedAt: new Date(b.failedAt) }));
    chosen.push(...list.slice(0, allowed).map((c) => c.id));
  }
  if (!chosen.length) return [];

  const rows = await prisma().$queryRaw<{ id: string }[]>`
    UPDATE "FailedPayment"
    SET "lockedBy" = ${workerId}, "lockedUntil" = (now() AT TIME ZONE 'UTC') + make_interval(secs => ${leaseSeconds})
    WHERE id IN (
      SELECT f.id FROM "FailedPayment" f
      WHERE f.id = ANY(${chosen.slice(0, limit)}::text[])
        AND (f."lockedUntil" IS NULL OR f."lockedUntil" < (now() AT TIME ZONE 'UTC'))
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id`;
  // Keep priority order for running them.
  const leased = new Set(rows.map((r) => r.id));
  return chosen.filter((id) => leased.has(id));
}

async function loadPayment(id: string) {
  return prisma().failedPayment.findUniqueOrThrow({
    where: { id },
    include: {
      customer: true,
      merchant: true,
      sequence: true,
      jobs: { where: { status: "scheduled" }, orderBy: { runAt: "asc" } },
      reviews: { where: { status: "pending" } },
    },
  });
}
type Loaded = Awaited<ReturnType<typeof loadPayment>>;
type Job = Loaded["jobs"][number];

async function decisionFor(p: Loaded, job: Job | null, source: "sequence" | "manual", now: Date, kind?: StepKind): Promise<Decision> {
  const db = prisma();
  const connection = await db.connection.findUnique({ where: { provider_externalAccountId: { provider: p.provider, externalAccountId: p.accountId } } });
  const retriesLast30d = await db.retryAttempt.count({ where: { failedPaymentId: p.id, attemptedAt: { gte: new Date(now.getTime() - 30 * DAY) } } });
  const step = job
    ? { kind: kind ?? (job.type as StepKind), label: job.label, runAt: job.runAt, source, smart: job.deferrals > 0 ? false : job.smart }
    : { kind: kind ?? ("end" as StepKind), label: kind ? "Manual action" : "End of sequence", runAt: now, source };
  const endAction = (p.sequence?.endAction as "cancel" | "pause" | "unpaid") ?? "cancel";
  return decide(decisionContextFrom({ payment: p, customer: p.customer, merchant: p.merchant, connection, endAction, retriesLast30d }, step, now));
}

/**
 * Run the next step for one invoice. `onlyIfDue` is the worker's mode;
 * without it the next step runs now (the dashboard's "Run next step").
 */
/** True when the billing account this payment belongs to is connected to its company right now. */
async function connected(p: { merchantId: string; provider: string; accountId: string }) {
  return (await prisma().connection.count({ where: { merchantId: p.merchantId, provider: p.provider as never, externalAccountId: p.accountId, status: "active" } })) > 0;
}

export async function runNextStep(paymentId: string, opts: { asOf?: Date; onlyIfDue?: boolean; simulate?: boolean } = {}): Promise<string> {
  const p = await loadPayment(paymentId);
  if (p.status !== "active") return `skipped: payment is ${p.status}`;
  if (!(await connected(p))) return "skipped: billing account disconnected";
  if (p.reviews.length) return "waiting for owner review";
  const asOf = opts.asOf ?? new Date();
  const job = p.jobs.find((j) => !j.awaitingReviewId) ?? null;
  if (job && opts.onlyIfDue && job.runAt > asOf) return "nothing due";
  if (!job && opts.onlyIfDue && p.nextDecisionAt && p.nextDecisionAt > asOf) return "nothing due";
  // Real time: decide now. A step run early by hand, or any step in a
  // fast-forward simulation, is decided as if it were its scheduled time.
  const now = job && (job.runAt > asOf || opts.simulate) ? job.runAt : asOf;
  const d = await decisionFor(p, job, "sequence", now);
  // The engine judges the step at its scheduled time; the timeline records
  // when things really happened (except in a fast-forward simulation).
  const at = opts.simulate ? now : new Date();
  await prisma().failedPayment.update({ where: { id: p.id }, data: { lastDecision: json(d) } });
  await logDecision(p.id, d, at);
  if (d.requiresApproval) {
    await createReview(p, d, job, at);
    await chargeCredits(p.merchant, "review", p.id, d.approveLabel);
    return `review requested: ${d.approveLabel}`;
  }
  // A decision that changes the plan (reschedule, skip, switch channel) is real thinking.
  if (!proceedsAsPlanned(d) && d.action !== "stop") await chargeCredits(p.merchant, "decision", p.id, d.summary.slice(0, 120));
  return applyDecision(p, d, job, { actor: "Engine", now: at });
}

function proceedsAsPlanned(d: Decision) {
  return (d.action === "retry" && d.proposed.kind === "retry") || (d.action === "message" && !["retry", "end"].includes(d.proposed.kind));
}

async function logDecision(paymentId: string, d: Decision, at: Date) {
  if (proceedsAsPlanned(d) && !d.requiresApproval) return;
  const titles: Record<Decision["action"], string> = {
    retry: "Retry approved by engine", message: "Reminder approved by engine", card_update_link: "Switched to a card update link", auth_link: "Switched to an authentication link",
    defer: "Rescheduled", skip_step: "Step skipped", hold: "Payment held", end_sequence: "Recovery ending", stop: "Nothing to do",
  };
  await prisma().paymentEvent.create({
    data: {
      failedPaymentId: paymentId, at, type: "decision",
      title: d.requiresApproval ? `Needs owner review: ${d.approveLabel.toLowerCase()}` : titles[d.action],
      detail: `${d.summary} Risk ${d.risk.score} (${d.risk.level}).`, result: d.requiresApproval ? "warning" : "info", actor: "Decision engine",
    },
  });
}

type Actionable = Pick<Decision, "action" | "channel" | "runAt" | "endAction" | "summary">;

/** Carry out a decision. Used for the engine's own decisions and for owner approvals. */
export async function applyDecision(p: Loaded, d: Actionable, job: Job | null, ctx: { actor: string; now: Date }): Promise<string> {
  const db = prisma();
  const { now, actor } = ctx;
  const event = (data: { type: string; title: string; detail?: string; result?: string }) =>
    db.paymentEvent.create({ data: { failedPaymentId: p.id, at: now, actor, ...data } });
  const finishJob = (status: "done" | "cancelled") => (job ? db.scheduledJob.update({ where: { id: job.id }, data: { status, attempts: { increment: 1 }, doneAt: status === "done" ? new Date() : null } }) : null);
  const cancelRest = () => db.scheduledJob.updateMany({ where: { failedPaymentId: p.id, status: "scheduled" }, data: { status: "cancelled" } });
  // Always the account this payment came from.
  const accountId = p.accountId;

  switch (d.action) {
    case "stop":
      await cancelRest();
      return `stopped: ${d.summary}`;

    case "defer":
      if (job) await db.scheduledJob.update({ where: { id: job.id }, data: { runAt: new Date(d.runAt), deferrals: { increment: 1 } } });
      else await db.failedPayment.update({ where: { id: p.id }, data: { nextDecisionAt: new Date(d.runAt) } });
      if (!job) await event({ type: "decision", title: "Decision postponed", detail: `${d.summary}. Next look on ${new Date(d.runAt).toUTCString()}.`, result: "info" });
      return `deferred to ${d.runAt}`;

    case "skip_step":
      await finishJob("cancelled");
      await event({ type: "decision", title: "Step skipped", detail: d.summary, result: "info" });
      return `skipped: ${d.summary}`;

    case "hold":
      await db.failedPayment.update({ where: { id: p.id }, data: { status: "paused" } });
      await event({ type: "paused", title: "Recovery paused", detail: d.summary, result: "warning" });
      return "held";

    case "end_sequence": {
      const action = d.endAction ?? (p.sequence?.endAction as "cancel" | "pause" | "unpaid") ?? "cancel";
      const done = await applyEndAction(accountId, action, { invoiceId: p.externalInvoiceId, subscriptionId: p.externalSubscriptionId }, { dryRun: p.merchant.dryRun });
      await cancelRest();
      await db.failedPayment.update({ where: { id: p.id }, data: { status: "lost" } });
      await event({ type: "lost", title: "Recovery ended", detail: `${d.summary} ${done}.`, result: "failed" });
      await audit(p.merchantId, actor, "payment.ended", p.id, done);
      return `ended: ${done}`;
    }

    case "retry": {
      const attemptNo = p.attempts + 1;
      const key = `rh_${p.id}_${job?.id ?? "manual"}_${attemptNo}`;
      const r = await payInvoice(accountId, p.externalInvoiceId, key, { dryRun: p.merchant.dryRun });
      if (!r.dryRun) await chargeCredits(p.merchant, "retry", p.id);
      await db.retryAttempt.create({ data: { failedPaymentId: p.id, idempotencyKey: `${key}_${now.getTime()}`, succeeded: r.ok, declineCode: r.ok ? null : r.declineCode, networkAdvice: r.ok ? null : r.networkAdvice } });
      await finishJob("done");
      if (r.ok) {
        await cancelRest();
        await db.failedPayment.update({ where: { id: p.id }, data: { attempts: attemptNo, status: "recovered", recoveredAt: now, recoveredAmountMinor: p.amountMinor, recoveredBy: "retry" } });
        await event({ type: "recovered", title: `Retry #${attemptNo} succeeded`, detail: r.alreadyPaid ? "Invoice was already paid" : `invoices.pay with idempotency key ${key}`, result: "success" });
        await audit(p.merchantId, actor, "retry.succeeded", p.id, key);
        await recordSuccessFee(p.id).catch((e) => console.error("[success fee]", p.id, e));
        return "recovered by retry";
      }
      const realDecline = r.declineCode !== "dry_run";
      const info = classifyDecline(r.declineCode);
      await db.failedPayment.update({
        where: { id: p.id },
        data: { attempts: attemptNo, ...(realDecline ? { declineCode: r.declineCode, declineCategory: info.category, networkAdvice: r.networkAdvice } : {}) },
      });
      await event({ type: "retry", title: r.dryRun ? `Retry #${attemptNo} (dry run, no charge)` : `Retry #${attemptNo} declined`, detail: r.message + (realDecline ? ` (${r.declineCode})` : ""), result: r.dryRun ? "info" : "failed" });
      await audit(p.merchantId, actor, "retry.attempted", p.id, `${r.declineCode}`);
      return r.dryRun ? "retry (dry run)" : `retry declined: ${r.declineCode}`;
    }

    case "message":
    case "card_update_link":
    case "auth_link": {
      const channel: Channel = d.channel ?? "email";
      const kind: MessageKind = d.action === "message" && job?.type === "final" ? "final" : (d.action as MessageKind);
      const to = channel === "email" ? p.customer.email : p.customer.phone;
      if (!to) {
        await finishJob("cancelled");
        await event({ type: "decision", title: "Message skipped", detail: `No ${channel === "email" ? "email address" : "phone number"} for this customer`, result: "warning" });
        return "skipped: no contact details";
      }
      const settings = readSettings(p.merchant);
      const brandName = settings.branding.brandName || p.merchant.name.replace(/ \(dev\)$/, "");
      const templates = await db.template.findMany({ where: { merchantId: p.merchantId, channel } });
      const tpl = chooseTemplate(templates, { purpose: kind, channel, stepTemplateKey: job?.templateKey, locale: p.customer.locale });
      const msg = await db.message.create({ data: { failedPaymentId: p.id, jobId: job?.id, kind, channel, to, status: "queued", templateId: tpl?.key ?? null } });
      const vars = {
        customerName: p.customer.name, amountMinor: p.amountMinor, currency: p.currency, planName: p.planName, cardLast4: p.cardLast4,
        cardExp: p.cardExpMonth && p.cardExpYear ? `${String(p.cardExpMonth).padStart(2, "0")}/${String(p.cardExpYear).slice(-2)}` : null,
        merchantName: brandName, updateLink: updateLinkFor(p.id, msg.id),
        pauseDate: new Date(now.getTime() + 7 * DAY).toLocaleDateString("en-US", { month: "long", day: "numeric" }),
      };
      let out: { subject?: string; text: string; html?: string };
      if (tpl) {
        out = renderTemplate({ channel: tpl.channel as "email" | "sms" | "whatsapp", subject: tpl.subject ?? undefined, preheader: tpl.preheader ?? undefined, body: tpl.body }, vars, { primary: settings.branding.primary });
      } else {
        const legacy = { kind, merchantName: brandName, customerName: p.customer.name, amountMinor: p.amountMinor, currency: p.currency, planName: p.planName, cardLast4: p.cardLast4, link: vars.updateLink };
        out = channel === "email" ? renderMessage(legacy) : { text: renderShort(legacy) };
      }
      const res = await sendMessage({ channel, to, subject: out.subject, text: out.text, html: out.html, fromName: brandName, toCustomer: true, dryRun: p.merchant.dryRun });
      await db.message.update({ where: { id: msg.id }, data: { status: res.ok ? "sent" : "failed", providerMessageId: res.providerMessageId, sentAt: res.ok ? now : null } });
      await finishJob("done");
      if (res.ok) await db.failedPayment.update({ where: { id: p.id }, data: { messagesSent: { increment: 1 } } });
      if (res.ok && res.transport !== "dry-run") await chargeCredits(p.merchant, channel, p.id);
      const label = kind === "card_update_link" ? "Card update link" : kind === "auth_link" ? "Authentication link" : kind === "final" ? "Final notice" : "Reminder";
      await event({
        type: channel,
        title: res.ok ? `${label} sent by ${channel === "sms" ? "SMS" : channel === "whatsapp" ? "WhatsApp" : "email"}` : `${label} failed to send`,
        detail: res.ok ? `To ${to} via ${res.transport === "dry-run" ? "dry run (not delivered)" : res.transport === "dev-log" ? "the dev log (not delivered)" : "Resend"}` : res.error,
        result: res.ok ? "info" : "failed",
      });
      return res.ok ? `sent ${kind} by ${channel}` : `send failed: ${res.error}`;
    }
  }
}

/* ---------------------------------- Reviews ---------------------------------- */

export async function createReview(p: Loaded, d: Decision, job: Job | null, now: Date) {
  const db = prisma();
  const policy = readPolicy(p.merchant);
  const review = await db.review.create({
    data: {
      merchantId: p.merchantId, failedPaymentId: p.id, jobId: job?.id, decision: json(d), riskScore: d.risk.score,
      createdAt: now, expiresAt: new Date(now.getTime() + policy.reviewTimeoutHours * 3_600_000),
    },
  });
  if (job) await db.scheduledJob.update({ where: { id: job.id }, data: { awaitingReviewId: review.id } });
  await db.paymentEvent.create({ data: { failedPaymentId: p.id, at: now, type: "review", title: "Sent to the owner for review", detail: d.approvalReasons[0], result: "warning", actor: "Decision engine" } });
  await audit(p.merchantId, "Decision engine", "review.requested", p.id, d.approveLabel);
  return review;
}

async function closeReview(id: string, status: "approved" | "rejected" | "expired", by: string, resolution: string, note?: string) {
  const db = prisma();
  const r = await db.review.findUniqueOrThrow({ where: { id } });
  if (r.status !== "pending") throw new Error(`This review was already ${r.status}.`);
  await db.review.update({ where: { id }, data: { status, decidedAt: new Date(), decidedBy: by, resolution, note } });
  if (r.jobId) await db.scheduledJob.updateMany({ where: { id: r.jobId }, data: { awaitingReviewId: null } });
  const p = await loadPayment(r.failedPaymentId);
  const job = r.jobId ? (p.jobs.find((j) => j.id === r.jobId) ?? null) : null;
  return { review: r, p, job, decision: r.decision as unknown as Decision };
}

export async function approveReview(id: string, by: string, note?: string) {
  const { review, p, job, decision } = await closeReview(id, "approved", by, "", note);
  await prisma().review.update({ where: { id }, data: { resolution: decision.approveLabel } });
  const now = new Date();
  await prisma().paymentEvent.create({ data: { failedPaymentId: p.id, at: now, type: "review", title: `Approved by ${by}: ${decision.approveLabel.toLowerCase()}`, detail: note, result: "success", actor: by } });
  await audit(review.merchantId, by, "review.approved", p.id, decision.approveLabel);
  if (p.status === "recovered" || p.status === "lost") return "Approved, but the payment was already closed, so nothing ran.";
  if (p.status === "paused" && decision.action !== "hold") await prisma().failedPayment.update({ where: { id: p.id }, data: { status: "active" } });
  return `Approved. ${await applyDecision(p, decision, job, { actor: by, now })}`;
}

export async function rejectReview(id: string, by: string, alternativeIndex?: number, note?: string) {
  const r0 = await prisma().review.findUniqueOrThrow({ where: { id } });
  const d0 = r0.decision as unknown as Decision;
  const alt = d0.alternatives[alternativeIndex ?? -1] ?? d0.alternatives.find((a) => a.safe);
  const { review, p, job } = await closeReview(id, "rejected", by, alt?.label ?? "Rejected with no action", note);
  const now = new Date();
  await prisma().paymentEvent.create({ data: { failedPaymentId: p.id, at: now, type: "review", title: `Rejected by ${by}`, detail: alt ? `Instead: ${alt.label}.${note ? ` Note: ${note}` : ""}` : note, result: "info", actor: by } });
  await audit(review.merchantId, by, "review.rejected", p.id, alt?.label);
  if (!alt || p.status === "recovered" || p.status === "lost") return "Rejected.";
  return `Rejected. Instead: ${alt.label}. ${await applyDecision(p, fromAlternative(alt, now), job, { actor: by, now })}`;
}

/** Unanswered reviews fall back to the safest alternative. Never a charge or a cancellation. */
export async function expireReviews(now = new Date()): Promise<number> {
  const due = await prisma().review.findMany({ where: { status: "pending", expiresAt: { lt: now } } });
  for (const r of due) {
    const d = r.decision as unknown as Decision;
    const alt = d.alternatives.find((a) => a.safe && a.action !== "retry" && a.action !== "end_sequence") ?? null;
    const { p, job } = await closeReview(r.id, "expired", "Engine (timeout)", alt ? `No answer in time: ${alt.label}` : "No answer in time");
    await prisma().paymentEvent.create({ data: { failedPaymentId: p.id, at: now, type: "review", title: "Review timed out", detail: alt ? `Applied the safest option: ${alt.label}.` : "No action taken.", result: "warning", actor: "Decision engine" } });
    if (alt && p.status === "active") await applyDecision(p, fromAlternative(alt, now), job, { actor: "Engine", now });
  }
  return due.length;
}

function fromAlternative(a: Alternative, now: Date): Actionable {
  return { action: a.action, channel: a.channel, endAction: a.endAction, runAt: new Date(now.getTime() + (a.deferHours ?? 0) * 3_600_000).toISOString(), summary: a.label };
}

/* ------------------------------ Manual actions ------------------------------- */

export type ManualAction =
  | { action: "retry_now" }
  | { action: "run_next" }
  | { action: "send_reminder"; channel: Channel }
  | { action: "pause" }
  | { action: "resume" }
  | { action: "mark_recovered" }
  | { action: "cancel" }
  | { action: "note"; text: string };

/** Owner actions from the dashboard. They skip approval but obey every hard rule. */
export async function manualAction(paymentId: string, a: ManualAction, actor: string): Promise<string> {
  const db = prisma();
  const p = await loadPayment(paymentId);
  const now = new Date();
  const open = p.status === "active" || p.status === "paused";
  const event = (data: { type: string; title: string; detail?: string; result?: string }) => db.paymentEvent.create({ data: { failedPaymentId: p.id, at: now, actor, ...data } });
  // Anything that reaches the customer or Stripe needs a live connection. Notes and
  // bookkeeping (pause, mark recovered, cancel in RetryHawk) still work.
  if ((a.action === "retry_now" || a.action === "send_reminder" || a.action === "run_next") && !(await connected(p))) {
    throw new Error("Stripe is disconnected for this account. Reconnect it to retry or send reminders.");
  }
  if (a.action === "retry_now" || a.action === "send_reminder" || a.action === "run_next") await assertCanSpend(p.merchant);
  switch (a.action) {
    case "retry_now": {
      if (!open) throw new Error("This payment is not in recovery.");
      const d = await decisionFor(p, null, "manual", now, "retry");
      if (d.action !== "retry") throw new Error(`Not retried. ${d.summary}`);
      return applyDecision(p, d, null, { actor, now });
    }
    case "run_next":
      if (p.status === "paused") throw new Error("This payment is paused. Resume it first.");
      if (!open) throw new Error("This payment is not in recovery.");
      if (p.reviews.length) throw new Error("This payment is waiting for your review.");
      return runNextStep(p.id, { asOf: now });
    case "send_reminder": {
      if (!open) throw new Error("This payment is not in recovery.");
      const d = await decisionFor(p, null, "manual", now, a.channel);
      if (["skip_step", "hold", "stop"].includes(d.action)) throw new Error(`Not sent. ${d.summary}`);
      return applyDecision(p, { ...d, action: d.action === "defer" ? "message" : d.action }, null, { actor, now });
    }
    case "pause":
      await db.failedPayment.update({ where: { id: p.id }, data: { status: "paused" } });
      await event({ type: "paused", title: "Recovery paused", detail: "No retries or messages until resumed", result: "warning" });
      await audit(p.merchantId, actor, "payment.paused", p.id);
      return "Paused";
    case "resume":
      await db.failedPayment.update({ where: { id: p.id }, data: { status: "active" } });
      await event({ type: "resumed", title: "Recovery resumed", result: "info" });
      await audit(p.merchantId, actor, "payment.resumed", p.id);
      return "Resumed";
    case "mark_recovered":
      await db.scheduledJob.updateMany({ where: { failedPaymentId: p.id, status: "scheduled" }, data: { status: "cancelled" } });
      await db.failedPayment.update({ where: { id: p.id }, data: { status: "recovered", recoveredAt: now, recoveredAmountMinor: p.amountMinor, recoveredBy: "organic" } });
      await event({ type: "recovered", title: "Marked as recovered by hand", detail: "Paid outside the billing provider", result: "success" });
      await audit(p.merchantId, actor, "payment.marked_recovered", p.id);
      return "Marked as recovered";
    case "cancel":
      await db.scheduledJob.updateMany({ where: { failedPaymentId: p.id, status: "scheduled" }, data: { status: "cancelled" } });
      await db.failedPayment.update({ where: { id: p.id }, data: { status: "lost" } });
      await event({ type: "lost", title: "Recovery stopped by the owner", detail: "No changes were made in Stripe", result: "failed" });
      await audit(p.merchantId, actor, "payment.cancelled", p.id);
      return "Recovery stopped";
    case "note":
      await event({ type: "note", title: "Note", detail: a.text, result: "info" });
      return "Note added";
  }
}

/** Read-only: what the engine would do with this invoice's next step right now. */
export async function previewNextDecision(paymentId: string) {
  const p = await loadPayment(paymentId);
  const job = p.jobs.find((j) => !j.awaitingReviewId) ?? null;
  const now = job && job.runAt > new Date() ? job.runAt : new Date();
  return { decision: await decisionFor(p, job, "sequence", now), job: job ? { label: job.label, runAt: job.runAt.toISOString() } : null };
}

async function audit(merchantId: string, actor: string, action: string, entityId: string, meta?: string) {
  await prisma().auditLog.create({ data: { merchantId, actor, action, entity: "failed_payment", entityId, meta } });
}


