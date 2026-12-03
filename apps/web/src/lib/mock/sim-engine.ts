import type { Channel, DeclineCategory, FailedPayment, ScheduledJob, Sequence, StepType, TimelineEvent } from "../types";
import { classifyDecline } from "@retryhawk/core";

// Provider-agnostic recovery engine (spec §3). Pure functions over a payment
// object so the same logic powers seeding, the simulator and manual actions.

export type Rng = () => number;

let counter = 0;
export const uid = (p: string) => `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const DAY = 86_400_000;

/** Snap a date to the nearest payday (1st, 15th, last day) within ±3 days. */
export function snapToPayday(d: Date): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const candidates = [
    new Date(Date.UTC(y, m, 1)),
    new Date(Date.UTC(y, m, 15)),
    new Date(Date.UTC(y, m, last)),
    new Date(Date.UTC(y, m + 1, 1)),
  ];
  let best = d;
  let bestDiff = 3.5 * DAY;
  for (const c of candidates) {
    const diff = Math.abs(c.getTime() - d.getTime());
    if (diff < bestDiff && c.getTime() >= d.getTime() - DAY) {
      best = c;
      bestDiff = diff;
    }
  }
  return best;
}

/** Local 10:00 (approx.) for a customer timezone offset label like "Australia/Sydney". */
const TZ_OFFSET: Record<string, number> = {
  "America/New_York": -5, "America/Los_Angeles": -8, "America/Chicago": -6, "Europe/London": 0, "Europe/Berlin": 1,
  "Europe/Paris": 1, "Australia/Sydney": 11, "Asia/Kolkata": 5.5, "America/Toronto": -5, "America/Sao_Paulo": -3,
  "Asia/Singapore": 8, "Pacific/Auckland": 13, "Asia/Tokyo": 9,
};
export function atLocalHour(d: Date, tz: string, hour: number) {
  const off = TZ_OFFSET[tz] ?? 0;
  const out = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0));
  out.setTime(out.getTime() + (hour - off) * 3_600_000);
  return out;
}

export function buildPlan(p: Pick<FailedPayment, "failedAt" | "declineCode" | "customer">, seq: Sequence): ScheduledJob[] {
  const info = classifyDecline(p.declineCode);
  const start = new Date(p.failedAt);
  const jobs: ScheduledJob[] = [];
  for (const step of seq.steps) {
    if (step.onlyIf && !step.onlyIf.includes(info.category)) continue;
    if (step.type === "retry" && !info.retry) continue; // hard / fraud / SCA: never blind-retry
    let runAt = new Date(start.getTime() + step.day * DAY);
    if (step.day > 0) {
      if (step.smart && step.type === "retry" && p.declineCode === "insufficient_funds") runAt = snapToPayday(runAt);
      runAt = atLocalHour(runAt, p.customer.timezone, step.type === "retry" ? 9 : 10);
      if (runAt.getTime() <= start.getTime()) runAt = new Date(start.getTime() + step.day * DAY);
    } else {
      runAt = new Date(start.getTime() + 60_000);
    }
    jobs.push({ id: uid("job"), runAt: runAt.toISOString(), type: step.type, label: step.label, status: "scheduled", stepId: step.id, smart: step.smart });
  }
  return jobs.sort((a, b) => a.runAt.localeCompare(b.runAt));
}

export function ingestEvents(p: FailedPayment, seqName: string, jobs: ScheduledJob[], eventId: string): TimelineEvent[] {
  const info = classifyDecline(p.declineCode);
  const t = new Date(p.failedAt).getTime();
  const planText = info.category === "SOFT" || info.category === "UNKNOWN"
    ? `${jobs.filter((j) => j.type === "retry").length} smart retries + ${jobs.filter((j) => j.type !== "retry").length} messages`
    : `No blind retries · card-update link + ${jobs.length} messages`;
  return [
    { id: uid("ev"), at: new Date(t).toISOString(), type: "webhook", title: "invoice.payment_failed received", detail: `Stripe event ${eventId} · signature verified · deduped`, result: "info", actor: "Stripe" },
    { id: uid("ev"), at: new Date(t + 900).toISOString(), type: "classified", title: `Classified as ${info.category}`, detail: `${info.label} (${info.code}). ${info.advice}`, result: "info", actor: "Engine" },
    { id: uid("ev"), at: new Date(t + 1800).toISOString(), type: "scheduled", title: `Enrolled in “${seqName}”`, detail: planText, result: "info", actor: "Engine" },
  ];
}

const SUCCESS_BY_CAT: Record<DeclineCategory, number> = { SOFT: 0.34, UNKNOWN: 0.25, HARD: 0.02, AUTH_REQUIRED: 0.05, FRAUD: 0.0 };
const CLICK_RECOVERY: Record<DeclineCategory, number> = { SOFT: 0.12, UNKNOWN: 0.12, HARD: 0.3, AUTH_REQUIRED: 0.35, FRAUD: 0.18 };

const channelOf = (t: StepType): Channel => (t === "final" ? "email" : t === "retry" ? "retry" : t);

export interface ExecResult { recovered: boolean; events: TimelineEvent[]; channel?: Channel }

/** Execute one job against a payment. `force` lets the simulator pick the outcome. */
export function executeJob(p: FailedPayment, job: ScheduledJob, rng: Rng, at: Date, force?: "success" | "fail"): ExecResult {
  const events: TimelineEvent[] = [];
  const iso = (offsetMs = 0) => new Date(at.getTime() + offsetMs).toISOString();
  job.status = "done";
  if (job.type === "retry") {
    p.attempts += 1;
    const ok = force ? force === "success" : rng() < SUCCESS_BY_CAT[p.category];
    if (ok) {
      events.push({ id: uid("ev"), at: iso(), type: "retry", title: `Retry #${p.attempts} succeeded`, detail: `invoices.pay · idempotency key rv_${job.id.slice(-6)}`, result: "success", actor: "Engine" });
      return { recovered: true, events, channel: "retry" };
    }
    const code = rng() < 0.7 ? p.declineCode : "try_again_later";
    events.push({ id: uid("ev"), at: iso(), type: "retry", title: `Retry #${p.attempts} declined`, detail: `Decline: ${code} · next attempt per schedule`, result: "failed", actor: "Engine" });
    return { recovered: false, events };
  }
  const ch = channelOf(job.type);
  p.messagesSent += 1;
  const what = ch === "email" ? "Email" : ch === "sms" ? "SMS" : "WhatsApp";
  events.push({ id: uid("ev"), at: iso(), type: ch === "email" ? "email" : ch === "sms" ? "sms" : "whatsapp", title: `${what} sent: ${job.label}`, detail: ch === "email" ? `To ${p.customer.email} · via Postmark` : `To ${p.customer.phone ?? "+1 •••"} · via Twilio`, result: "info", actor: "Messaging" });
  const opened = force === "success" || rng() < 0.62;
  if (opened) events.push({ id: uid("ev"), at: iso(42 * 60_000), type: "opened", title: `${what} opened`, result: "info", actor: "Customer" });
  const clicked = force === "success" || (opened && rng() < 0.45);
  if (clicked) {
    events.push({ id: uid("ev"), at: iso(47 * 60_000), type: "clicked", title: "Clicked card-update link", detail: "Redirected to Stripe Billing Portal", result: "info", actor: "Customer" });
    const ok = force ? force === "success" : rng() < CLICK_RECOVERY[p.category] * 2.2;
    if (ok) {
      events.push({ id: uid("ev"), at: iso(52 * 60_000), type: "card_updated", title: "Payment method updated", detail: "payment_method.attached · new card •••• " + String(1000 + Math.floor(rng() * 8999)), result: "success", actor: "Customer" });
      return { recovered: true, events, channel: ch };
    }
  }
  return { recovered: false, events };
}

export function markRecovered(p: FailedPayment, at: Date, channel: Channel, title?: string) {
  p.status = "recovered";
  p.recoveredAt = at.toISOString();
  p.recoveredAmount = p.amount;
  p.recoveredBy = channel;
  for (const j of p.jobs) if (j.status === "scheduled") j.status = "cancelled";
  p.events.push({ id: uid("ev"), at: new Date(at.getTime() + 2000).toISOString(), type: "recovered", title: title ?? "invoice.paid, payment recovered", detail: `Attributed to ${channel.replace("_", " ")} · remaining steps cancelled`, result: "success", actor: "Stripe" });
}

export function markLost(p: FailedPayment, at: Date, endAction: Sequence["endAction"]) {
  p.status = "lost";
  for (const j of p.jobs) if (j.status === "scheduled") j.status = "cancelled";
  const what = endAction === "cancel" ? "subscription cancelled" : endAction === "pause" ? "subscription paused" : "invoice marked uncollectible";
  p.events.push({ id: uid("ev"), at: at.toISOString(), type: "lost", title: "Sequence ended, " + what, detail: "Applied merchant end action", result: "failed", actor: "Engine" });
}
