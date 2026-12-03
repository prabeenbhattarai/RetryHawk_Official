import "server-only";
import type { Channel, DeclineCategory, FailedPayment, OverviewData, Sequence, Settings, Template, WebhookEvent } from "../types";
import { buildPlan, ingestEvents, markLost, markRecovered, uid } from "../core/engine";
import { classifyDecline } from "../core/declines";
import { makeCustomer, pickSequence } from "./seed";
import { applyDecision, approveReview, decideStep, expireReviews, rejectReview, runNextStep, seedReviews } from "./decisions";
import { audit, refreshSequenceStats, resetState, state, toUsd, type DB } from "./state";
export { audit, toUsd };

const DAY = 86_400_000;

/** The store, with demo reviews created on first use. */
export function db() {
  const d = state();
  if (!d.reviewsSeeded) {
    d.reviewsSeeded = true;
    seedReviews();
  }
  return d;
}
export function resetDb() {
  resetState();
  db();
}

// Queries and mutations over the in-memory database (see state.ts).
// Restart the dev server or POST /api/dev/reset to reseed.

/* --------------------------------- Overview -------------------------------- */

export function getOverview(range: string): OverviewData {
  const d = db();
  const days = range === "7d" ? 7 : range === "90d" ? 90 : 30;
  const now = Date.now();
  const from = now - days * DAY;
  const prevFrom = from - days * DAY;
  const inRange = (iso: string | undefined, a: number, b: number) => !!iso && new Date(iso).getTime() >= a && new Date(iso).getTime() < b;

  const failedNow = d.payments.filter((p) => inRange(p.failedAt, from, now));
  const failedPrev = d.payments.filter((p) => inRange(p.failedAt, prevFrom, from));
  const recNow = d.payments.filter((p) => p.status === "recovered" && inRange(p.recoveredAt, from, now));
  const recPrev = d.payments.filter((p) => p.status === "recovered" && inRange(p.recoveredAt, prevFrom, from));
  const sum = (ps: FailedPayment[]) => ps.reduce((a, p) => a + toUsd(p.amount, p.currency), 0);

  const settledNow = failedNow.filter((p) => p.status === "recovered" || p.status === "lost");
  const settledPrev = failedPrev.filter((p) => p.status === "recovered" || p.status === "lost");
  const rate = (ps: FailedPayment[]) => (ps.length ? sum(ps.filter((p) => p.status === "recovered")) / Math.max(1, sum(ps)) : 0);

  const active = d.payments.filter((p) => p.status === "active" || p.status === "paused");
  const series: OverviewData["series"] = [];
  const bucket = days === 90 ? 3 : days === 30 ? 2 : 1;
  for (let t = from; t < now; t += bucket * DAY) {
    const e = t + bucket * DAY;
    series.push({
      date: new Date(t).toISOString().slice(0, 10),
      failed: sum(d.payments.filter((p) => inRange(p.failedAt, t, e))) / 100,
      recovered: sum(d.payments.filter((p) => p.status === "recovered" && inRange(p.recoveredAt, t, e))) / 100,
    });
  }
  const cats: DeclineCategory[] = ["SOFT", "HARD", "AUTH_REQUIRED", "FRAUD", "UNKNOWN"];
  const byCategory = cats.map((c) => ({
    category: c,
    failed: sum(failedNow.filter((p) => p.category === c)) / 100,
    recovered: sum(failedNow.filter((p) => p.category === c && p.status === "recovered")) / 100,
  }));
  const chans: Channel[] = ["retry", "email", "sms", "whatsapp", "card_update", "organic"];
  const byChannel = chans
    .map((c) => {
      const ps = recNow.filter((p) => p.recoveredBy === c);
      return { channel: c, amount: sum(ps) / 100, count: ps.length };
    })
    .filter((c) => c.count > 0 || c.channel === "whatsapp");
  const codeMap = new Map<string, { count: number; rec: number }>();
  for (const p of failedNow) {
    const m = codeMap.get(p.declineCode) ?? { count: 0, rec: 0 };
    m.count++;
    if (p.status === "recovered") m.rec++;
    codeMap.set(p.declineCode, m);
  }
  const topCodes = [...codeMap.entries()].map(([code, v]) => ({ code, count: v.count, rate: v.rec / v.count })).sort((a, b) => b.count - a.count).slice(0, 6);

  const activity = d.payments
    .flatMap((p) => p.events.map((e) => ({ ...e, paymentId: p.id, customer: p.customer.name, amount: p.amount, currency: p.currency })))
    .filter((e) => ["recovered", "retry", "email", "sms", "card_updated", "webhook", "lost", "clicked", "whatsapp"].includes(e.type))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 14);
  const upcoming = active
    .flatMap((p) => p.jobs.filter((j) => j.status === "scheduled").map((j) => ({ ...j, paymentId: p.id, customer: p.customer.name, amount: p.amount, currency: p.currency })))
    .sort((a, b) => a.runAt.localeCompare(b.runAt))
    .slice(0, 8);
  const preDunningSaves = d.expiring.filter((e) => e.status === "updated").length;
  const recovered = sum(recNow);
  const planCost = d.settings.merchant.plan === "starter" ? 2900 : d.settings.merchant.plan === "scale" ? 19900 : 7900;

  return {
    range,
    kpis: {
      recovered,
      recoveredPrev: sum(recPrev),
      recoveryRate: rate(settledNow),
      recoveryRatePrev: rate(settledPrev),
      activeCount: active.length,
      atRisk: sum(active),
      avgDaysToRecover: recNow.length ? recNow.reduce((a, p) => a + (new Date(p.recoveredAt!).getTime() - new Date(p.failedAt).getTime()) / DAY, 0) / recNow.length : 0,
      preDunningSaves,
      roi: recovered / (planCost * (days / 30)),
    },
    series,
    byCategory,
    byChannel,
    topCodes,
    activity,
    upcoming,
  };
}

/* --------------------------------- Payments -------------------------------- */

export function listPayments(q: { status?: string; category?: string; search?: string; sort?: string }) {
  let ps = db().payments;
  if (q.status && q.status !== "all") ps = ps.filter((p) => p.status === q.status);
  if (q.category && q.category !== "all") ps = ps.filter((p) => p.category === q.category);
  if (q.search) {
    const s = q.search.toLowerCase();
    ps = ps.filter((p) => p.customer.name.toLowerCase().includes(s) || p.customer.email.toLowerCase().includes(s) || p.invoiceId.toLowerCase().includes(s) || p.declineCode.includes(s));
  }
  if (q.sort === "amount") ps = [...ps].sort((a, b) => toUsd(b.amount, b.currency) - toUsd(a.amount, a.currency));
  const all = db().payments;
  const counts = {
    all: all.length,
    active: all.filter((p) => p.status === "active").length,
    recovered: all.filter((p) => p.status === "recovered").length,
    lost: all.filter((p) => p.status === "lost").length,
    paused: all.filter((p) => p.status === "paused").length,
  };
  return {
    counts,
    items: ps.map((p) => ({
      ...p,
      events: undefined,
      lastEvent: p.events[p.events.length - 1],
      nextJob: p.jobs.find((j) => j.status === "scheduled"),
      usd: toUsd(p.amount, p.currency),
    })),
  };
}

export function getPayment(id: string) {
  const p = db().payments.find((x) => x.id === id);
  if (!p) return null;
  const seq = db().sequences.find((s) => s.id === p.sequenceId);
  const pendingReview = p.pendingReviewId ? db().reviews.find((r) => r.id === p.pendingReviewId && r.status === "pending") ?? null : null;
  return { ...p, sequence: seq ? { id: seq.id, name: seq.name, endAction: seq.endAction } : null, decline: classifyDecline(p.declineCode), usd: toUsd(p.amount, p.currency), pendingReview };
}

/** What the engine would decide if the next step ran right now. Read-only. */
export function previewDecision(id: string) {
  const p = db().payments.find((x) => x.id === id);
  if (!p) throw new Error("Payment not found");
  const job = p.jobs.filter((j) => j.status === "scheduled").sort((a, b) => a.runAt.localeCompare(b.runAt))[0] ?? null;
  const saved = p.lastDecision;
  const d = decideStep(p, job, "sequence", job ? new Date(job.runAt) : new Date());
  p.lastDecision = saved; // preview must not change state
  return { decision: d, job };
}

/* --------------------------------- Reviews --------------------------------- */

export function listReviews(status: string) {
  expireReviews();
  const all = db().reviews;
  const counts = {
    pending: all.filter((r) => r.status === "pending").length,
    approved: all.filter((r) => r.status === "approved").length,
    rejected: all.filter((r) => r.status === "rejected").length,
    expired: all.filter((r) => r.status === "expired").length,
    all: all.length,
  };
  const items = (status === "all" ? all : all.filter((r) => r.status === (status || "pending")))
    .slice()
    .sort((a, b) => (a.status === "pending" && b.status === "pending" ? b.decision.risk.score - a.decision.risk.score : b.createdAt.localeCompare(a.createdAt)));
  return { counts, items };
}

export function actOnReview(id: string, body: { action: "approve" | "reject"; alternative?: number; note?: string }, actor = "Alex Rivera") {
  const r = body.action === "approve" ? approveReview(id, actor, body.note) : rejectReview(id, actor, body.alternative, body.note);
  const p = db().payments.find((x) => x.id === r.review.paymentId)!;
  p.events.sort((x, y) => x.at.localeCompare(y.at));
  refreshSequenceStats(db());
  return { message: r.message, review: r.review, payment: getPayment(p.id) };
}

export type PaymentAction =
  | { action: "retry_now"; outcome?: "success" | "fail" }
  | { action: "run_next"; outcome?: "success" | "fail" }
  | { action: "send_reminder"; channel: "email" | "sms" | "whatsapp" }
  | { action: "pause" }
  | { action: "resume" }
  | { action: "mark_recovered" }
  | { action: "cancel" }
  | { action: "card_updated" }
  | { action: "note"; text: string };

export function actOnPayment(id: string, a: PaymentAction, actor = "Alex Rivera") {
  const d = db();
  const p = d.payments.find((x) => x.id === id);
  if (!p) throw new Error("Payment not found");
  const now = new Date();
  const seq = d.sequences.find((s) => s.id === p.sequenceId)!;
  const isOpen = p.status === "active" || p.status === "paused";
  let message = "";

  switch (a.action) {
    case "retry_now": {
      if (!isOpen) throw new Error("Payment is not active");
      // Owner-triggered retries skip approval but still obey every hard rule.
      const dec = decideStep(p, null, "manual", now, "retry");
      if (dec.action !== "retry") throw new Error(`Not retried. ${dec.summary}`);
      const r = applyDecision(p, dec, null, { actor, now, outcome: a.outcome });
      message = r.message;
      audit(actor, "retry.manual", "failed_payment", p.id, r.recovered ? "succeeded" : "declined");
      break;
    }
    case "run_next": {
      if (p.status === "paused") throw new Error("This payment is paused. Resume it first.");
      if (!isOpen) throw new Error("Payment is not active");
      message = runNextStep(p, { outcome: a.outcome }).message;
      break;
    }
    case "send_reminder": {
      if (!isOpen) throw new Error("Payment is not active");
      const dec = decideStep(p, null, "manual", now, a.channel);
      if (dec.action === "skip_step" || dec.action === "hold" || dec.action === "stop") throw new Error(`Not sent. ${dec.summary}`);
      const r = applyDecision(p, { ...dec, action: dec.action === "defer" ? "message" : dec.action }, null, { actor, now, outcome: "fail" });
      message = dec.channel && dec.channel !== a.channel ? `${r.message} (switched from ${a.channel} because of consent)` : r.message;
      audit(actor, "message.manual", "failed_payment", p.id, dec.channel ?? a.channel);
      break;
    }
    case "pause":
      p.status = "paused";
      p.events.push({ id: uid("ev"), at: now.toISOString(), type: "paused", title: "Sequence paused", detail: "No retries or messages until resumed", result: "warning", actor });
      audit(actor, "payment.paused", "failed_payment", p.id);
      message = "Sequence paused";
      break;
    case "resume":
      p.status = "active";
      p.events.push({ id: uid("ev"), at: now.toISOString(), type: "resumed", title: "Sequence resumed", result: "info", actor });
      audit(actor, "payment.resumed", "failed_payment", p.id);
      message = "Sequence resumed";
      break;
    case "mark_recovered":
      markRecovered(p, now, "organic", "Marked as recovered manually");
      audit(actor, "payment.marked_recovered", "failed_payment", p.id);
      message = "Marked as recovered";
      break;
    case "cancel":
      markLost(p, now, seq.endAction);
      audit(actor, "payment.cancelled", "failed_payment", p.id);
      message = "Recovery stopped";
      break;
    case "card_updated":
      if (!isOpen) throw new Error("Payment is not active");
      p.events.push({ id: uid("ev"), at: now.toISOString(), type: "card_updated", title: "Payment method updated", detail: "Customer used hosted card-update page", result: "success", actor: "Customer" });
      p.events.push({ id: uid("ev"), at: new Date(now.getTime() + 800).toISOString(), type: "retry", title: `Retry #${++p.attempts} succeeded`, detail: "Auto-retry on new payment method", result: "success", actor: "Engine" });
      markRecovered(p, new Date(now.getTime() + 1200), "card_update");
      message = "Card updated & payment collected";
      break;
    case "note":
      p.events.push({ id: uid("ev"), at: now.toISOString(), type: "note", title: "Note", detail: a.text, result: "info", actor });
      message = "Note added";
      break;
  }
  p.events.sort((x, y) => x.at.localeCompare(y.at));
  refreshSequenceStats(d);
  return { message, payment: getPayment(p.id) };
}

/* -------------------------------- Simulator -------------------------------- */

export interface SimulateInput {
  declineCode: string;
  amount: number; // major units
  currency: string;
  customerName?: string;
  email?: string;
  duplicate?: boolean;
}

export function simulateFailure(input: SimulateInput) {
  const d = db();
  const now = new Date();
  const info = classifyDecline(input.declineCode);
  const cust = makeCustomer(d.rng, Math.floor(d.rng() * 9999));
  if (input.customerName) {
    cust.name = input.customerName;
    cust.email = input.email || input.customerName.toLowerCase().replace(/\s+/g, ".") + "@example.com";
  }
  const minor = Math.round(input.amount * 100);
  const seq = pickSequence(d.sequences, info.category, toUsd(minor, input.currency) / 100);
  const eventId = `evt_1Q${Math.floor(d.rng() * 1e12).toString(36)}`;
  const p: FailedPayment = {
    id: uid("fp"),
    invoiceId: `in_1Q${Math.floor(d.rng() * 1e10).toString(36).toUpperCase()}`,
    provider: "stripe",
    customer: cust,
    plan: minor >= 30000 ? "Business · monthly" : minor >= 10000 ? "Team · monthly" : "Pro · monthly",
    amount: minor,
    currency: input.currency,
    declineCode: input.declineCode,
    category: info.category,
    failedAt: now.toISOString(),
    status: "active",
    sequenceId: seq.id,
    card: { brand: "visa", last4: String(1000 + Math.floor(d.rng() * 8999)), expMonth: 4, expYear: 2027 },
    attempts: 0,
    messagesSent: 0,
    events: [],
    jobs: [],
  };
  p.jobs = buildPlan(p, seq);
  p.events = ingestEvents(p, seq.name, p.jobs, eventId);
  d.payments.unshift(p);
  const latency = 40 + Math.floor(d.rng() * 90);
  d.webhooks.unshift({
    id: uid("wh"), provider: "stripe", externalId: eventId, type: "invoice.payment_failed", receivedAt: now.toISOString(), status: "processed", latencyMs: latency, paymentId: p.id,
    payload: { id: eventId, type: "invoice.payment_failed", livemode: false, data: { object: { id: p.invoiceId, customer: cust.id, amount_due: minor, currency: input.currency.toLowerCase(), attempt_count: 1, charge: { failure_code: input.declineCode } } } },
  });
  if (input.duplicate) {
    d.webhooks.unshift({ id: uid("wh"), provider: "stripe", externalId: eventId, type: "invoice.payment_failed", receivedAt: new Date(now.getTime() + 1500).toISOString(), status: "duplicate", latencyMs: 6, paymentId: p.id, payload: { note: "Duplicate delivery, ignored by idempotency check", id: eventId } });
  }
  refreshSequenceStats(d);
  return { payment: getPayment(p.id)!, eventId, latency, sequence: seq, decline: info, duplicateIgnored: !!input.duplicate };
}

/* ------------------------------ Simple getters ----------------------------- */

export const listSequences = () => db().sequences;
export const getSequence = (id: string) => db().sequences.find((s) => s.id === id) ?? null;
export function saveSequence(s: Sequence) {
  const d = db();
  const i = d.sequences.findIndex((x) => x.id === s.id);
  s.updatedAt = new Date().toISOString();
  if (s.isDefault) d.sequences.forEach((x) => (x.isDefault = x.id === s.id));
  if (i >= 0) d.sequences[i] = { ...s, stats: d.sequences[i].stats };
  else d.sequences.push({ ...s, stats: { enrolled: 0, recovered: 0, recoveredAmount: 0 } });
  audit("Alex Rivera", i >= 0 ? "sequence.updated" : "sequence.created", "sequence", s.id, s.name);
  return getSequence(s.id);
}
export function createSequence(name: string) {
  const s: Sequence = {
    id: uid("seq"), name, description: "Custom sequence", isDefault: false, active: false, appliesTo: ["SOFT"], endAction: "cancel",
    stats: { enrolled: 0, recovered: 0, recoveredAmount: 0 }, updatedAt: new Date().toISOString(),
    steps: [
      { id: uid("st"), day: 0, type: "email", label: "Friendly heads-up", templateId: "tpl_failed_friendly" },
      { id: uid("st"), day: 3, type: "retry", label: "Smart retry", smart: true },
    ],
  };
  db().sequences.push(s);
  audit("Alex Rivera", "sequence.created", "sequence", s.id, name);
  return s;
}

export const listTemplates = () => db().templates;
export const getTemplate = (id: string) => db().templates.find((t) => t.id === id) ?? null;
export function saveTemplate(t: Template) {
  const d = db();
  const i = d.templates.findIndex((x) => x.id === t.id);
  t.updatedAt = new Date().toISOString();
  if (i >= 0) d.templates[i] = { ...t, stats: d.templates[i].stats };
  else d.templates.push({ ...t, stats: { sent: 0, openRate: 0, clickRate: 0, recoveryRate: 0 } });
  audit("Alex Rivera", i >= 0 ? "template.updated" : "template.created", "template", t.id, t.name);
  return getTemplate(t.id);
}

export const listExpiring = () => db().expiring;
export function remindExpiring(id: string) {
  const e = db().expiring.find((x) => x.id === id);
  if (!e) throw new Error("Not found");
  e.status = "reminded";
  if (!e.remindersSent.includes(0)) e.remindersSent = [...e.remindersSent, e.daysLeft];
  audit("Alex Rivera", "predunning.sent", "customer", e.customer.id, `Card •••• ${e.card.last4}`);
  return e;
}
export function markExpiringUpdated(id: string) {
  const e = db().expiring.find((x) => x.id === id);
  if (!e) throw new Error("Not found");
  e.status = "updated";
  return e;
}

export function getReports() {
  const d = db();
  const ps = d.payments;
  const sum = (xs: FailedPayment[]) => xs.reduce((a, p) => a + toUsd(p.amount, p.currency), 0) / 100;
  const group = <K extends string>(key: (p: FailedPayment) => K) => {
    const m = new Map<K, FailedPayment[]>();
    for (const p of ps) m.set(key(p), [...(m.get(key(p)) ?? []), p]);
    return [...m.entries()].map(([k, xs]) => {
      const settled = xs.filter((p) => p.status !== "active" && p.status !== "paused");
      const rec = xs.filter((p) => p.status === "recovered");
      return { key: k, count: xs.length, failed: sum(xs), recovered: sum(rec), rate: settled.length ? rec.length / settled.length : 0 };
    }).sort((a, b) => b.failed - a.failed);
  };
  const monthly = new Map<string, { failed: number; recovered: number }>();
  for (const p of ps) {
    const k = p.failedAt.slice(0, 7);
    const m = monthly.get(k) ?? { failed: 0, recovered: 0 };
    m.failed += toUsd(p.amount, p.currency) / 100;
    if (p.status === "recovered") m.recovered += toUsd(p.amount, p.currency) / 100;
    monthly.set(k, m);
  }
  const ttr = [0, 1, 3, 7, 14, 21].map((lo, i, arr) => {
    const hi = arr[i + 1] ?? 999;
    const n = ps.filter((p) => p.status === "recovered" && p.recoveredAt).filter((p) => {
      const days = (new Date(p.recoveredAt!).getTime() - new Date(p.failedAt).getTime()) / DAY;
      return days >= lo && days < hi;
    }).length;
    return { bucket: hi === 999 ? `${lo}d+` : `${lo} to ${hi}d`, count: n };
  });
  return {
    byCode: group((p) => p.declineCode),
    byCountry: group((p) => p.customer.country),
    byBrand: group((p) => p.card.brand),
    byChannel: group((p) => (p.status === "recovered" ? p.recoveredBy ?? "organic" : "unrecovered")).filter((x) => x.key !== "unrecovered"),
    byPlan: group((p) => p.plan),
    monthly: [...monthly.entries()].sort().map(([month, v]) => ({ month, ...v })),
    timeToRecover: ttr,
    totals: { failed: sum(ps), recovered: sum(ps.filter((p) => p.status === "recovered")), count: ps.length },
  };
}

export const listIntegrations = () => db().integrations;
export function toggleIntegration(id: string, connect: boolean) {
  const i = db().integrations.find((x) => x.id === id);
  if (!i) throw new Error("Not found");
  if (i.status === "coming_soon") throw new Error(`${i.name} is on our roadmap. We'll email you when it ships.`);
  i.status = connect ? "connected" : "available";
  i.connectedAt = connect ? new Date().toISOString() : undefined;
  i.account = connect ? i.account ?? (i.category === "billing" ? "acct_test_" + Math.random().toString(36).slice(2, 8) : "Connected workspace") : undefined;
  audit("Alex Rivera", connect ? "integration.connected" : "integration.disconnected", "integration", id, i.name);
  return i;
}

export const listWebhooks = () => db().webhooks.slice(0, 200);
export function replayWebhook(id: string) {
  const w = db().webhooks.find((x) => x.id === id);
  if (!w) throw new Error("Not found");
  const copy: WebhookEvent = { ...w, id: uid("wh"), receivedAt: new Date().toISOString(), status: "duplicate", latencyMs: 5 };
  if (w.status === "failed") {
    copy.status = "processed";
    copy.latencyMs = 61;
  }
  db().webhooks.unshift(copy);
  audit("Alex Rivera", "webhook.replayed", "webhook", w.externalId, copy.status === "duplicate" ? "Ignored: already processed (idempotent)" : "Re-processed successfully");
  return copy;
}

export const listAudit = () => db().audit;
export const getSettings = () => db().settings;
export function updateSettings(patch: Partial<Settings>) {
  const d = db();
  d.settings = { ...d.settings, ...patch };
  audit("Alex Rivera", "settings.updated", "settings", Object.keys(patch).join(","));
  return d.settings;
}

export function lookupUpdateToken(token: string) {
  const p = db().payments.find((x) => x.id === token);
  if (!p) return null;
  return { id: p.id, customer: p.customer.name.split(" ")[0], amount: p.amount, currency: p.currency, plan: p.plan, card: p.card, status: p.status, category: p.category, brand: db().settings.branding };
}

export const getSession = () => db().session;
export function setSession(s: DB["session"]) {
  db().session = s;
}
