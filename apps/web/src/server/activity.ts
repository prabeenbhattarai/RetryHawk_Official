import "server-only";
import { prisma } from "@retryhawk/db";
import { byPriority, nextFreeSlotAt, stepsUsedThisHour } from "@retryhawk/recovery";
import { recoveryMode } from "./recovery-mode";
import { accountScope } from "./scope";
import { usdCents } from "./live";

// "What is RetryHawk doing right now" for one company: work in progress, the next
// steps with their times, what's waiting for the owner, and what just happened.

const CRON_MINUTES = 5;

export async function liveActivity() {
  const sc = await accountScope();
  const merchant = { id: sc.merchantId };
  const db = prisma();
  const now = new Date();
  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const active = { ...sc.payments, status: "active" as const };

  const [mode, running, upNext, dueNow, scheduled, waiting, recent, doneToday, inRecovery, lastEngine] = await Promise.all([
    recoveryMode(),
    db.failedPayment.findMany({ where: { ...active, lockedUntil: { gt: now } }, include: { customer: true }, take: 10 }),
    db.scheduledJob.findMany({
      where: { status: "scheduled", awaitingReviewId: null, failedPayment: active },
      orderBy: { runAt: "asc" },
      take: 40,
      include: { failedPayment: { include: { customer: true } } },
    }),
    db.scheduledJob.count({ where: { status: "scheduled", awaitingReviewId: null, runAt: { lte: now }, failedPayment: active } }),
    db.scheduledJob.count({ where: { status: "scheduled", failedPayment: active } }),
    db.review.findMany({ where: { merchantId: merchant.id, status: "pending", failedPayment: { accountId: sc.accountId } }, orderBy: { createdAt: "asc" }, take: 10, include: { failedPayment: { include: { customer: true } } } }),
    db.paymentEvent.findMany({ where: { failedPayment: sc.payments }, orderBy: { at: "desc" }, take: 50, include: { failedPayment: { include: { customer: true } } } }),
    db.paymentEvent.count({ where: { failedPayment: sc.payments, at: { gte: startOfDay }, type: { in: ["retry", "email", "sms", "whatsapp", "recovered"] } } }),
    db.failedPayment.count({ where: active }),
    db.paymentEvent.findFirst({ where: { failedPayment: sc.payments, actor: "Engine" }, orderBy: { at: "desc" }, select: { at: true } }),
  ]);

  const who = (c: { name: string | null; email: string | null; externalId: string }) => c.name ?? c.email ?? c.externalId;

  // Hourly allowance and queue order: due work runs highest expected recovery first.
  const [limitRow, used, freeAt] = await Promise.all([
    db.merchant.findUnique({ where: { id: merchant.id }, select: { stepsPerHour: true } }),
    stepsUsedThisHour(merchant.id, now),
    nextFreeSlotAt(merchant.id, now),
  ]);
  const perHour = limitRow?.stepsPerHour ?? 5;
  const remaining = Math.max(0, perHour - used);
  const duePayments = [...new Map(upNext.filter((j) => j.runAt <= now).map((j) => [j.failedPaymentId, j.failedPayment])).values()].sort(byPriority);
  const rank = new Map(duePayments.map((p, i) => [p.id, i + 1]));
  const next = new Date(Math.ceil(now.getTime() / (CRON_MINUTES * 60_000)) * CRON_MINUTES * 60_000);

  return {
    mode,
    engine: {
      // The engine only works for connected companies out of practice mode.
      working: mode.connected && !mode.practice,
      nextCheckAt: next.toISOString(),
      lastActionAt: lastEngine?.at.toISOString() ?? null,
      everyMinutes: CRON_MINUTES,
    },
    counts: { inRecovery, scheduled, dueNow, waiting: waiting.length, doneToday },
    allowance: { perHour, used, remaining, nextFreeAt: remaining > 0 ? null : (freeAt?.toISOString() ?? null) },
    running: running.map((p) => ({ paymentId: p.id, customer: who(p.customer), amount: p.amountMinor, currency: p.currency, usd: usdCents(p.amountMinor, p.currency) })),
    upNext: upNext.map((j) => ({
      id: j.id,
      paymentId: j.failedPaymentId,
      customer: who(j.failedPayment.customer),
      email: j.failedPayment.customer.email,
      amount: j.failedPayment.amountMinor,
      currency: j.failedPayment.currency,
      type: j.type,
      label: j.label,
      runAt: j.runAt.toISOString(),
      smart: j.smart,
      due: j.runAt <= now,
      deferrals: j.deferrals,
      // Place in the queue among due work, and whether it fits this hour's allowance.
      queue: j.runAt <= now ? rank.get(j.failedPaymentId) ?? null : null,
      fitsThisHour: j.runAt <= now ? (rank.get(j.failedPaymentId) ?? Infinity) <= remaining : null,
    })),
    waiting: waiting.map((r) => ({
      id: r.id,
      paymentId: r.failedPaymentId,
      customer: who(r.failedPayment.customer),
      amount: r.failedPayment.amountMinor,
      currency: r.failedPayment.currency,
      summary: (r.decision as { summary?: string } | null)?.summary ?? "A risky step needs your approval",
      risk: r.riskScore,
      expiresAt: r.expiresAt.toISOString(),
    })),
    recent: recent.map((e) => ({
      id: e.id,
      paymentId: e.failedPaymentId,
      customer: who(e.failedPayment.customer),
      at: e.at.toISOString(),
      type: e.type,
      title: e.title,
      detail: e.detail,
      result: e.result,
      actor: e.actor,
    })),
  };
}
