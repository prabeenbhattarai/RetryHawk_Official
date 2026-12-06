import "server-only";
import { prisma } from "@retryhawk/db";
import { canRecover } from "@retryhawk/core";
import { envFlag, fetchAccountName, isDryRun } from "@retryhawk/recovery";
import { HttpError, requireMerchant, requireOwner } from "./session";
import { accountScope } from "./scope";

// Practice mode (dry run) vs live recovery for one company.
// Every company starts in practice: RetryHawk imports, plans and decides, but runs
// no step. The owner starts recovery when ready, and can pause it again.

export type RecoveryMode = {
  /** The company's own choice. */
  practice: boolean;
  /** What actually happens: practice, or the server forcing dry run. */
  effectiveDryRun: boolean;
  /** Why the server forces dry run, if it does. */
  serverReason: string | null;
  liveSince: string | null;
  connected: boolean;
  canSwitch: boolean;
  emailReady: boolean;
  keyMode: "test" | "live" | null;
  planned: number;
  /** RetryHawk plan: recovery needs a paid plan or trial, and credits. */
  plan: string;
  planActive: boolean;
  credits: number;
  /** The connected Stripe account, so it's clear whose data is on screen. */
  account: { id: string; name: string | null; livemode: boolean } | null;
};

function serverReason() {
  if (!process.env.STRIPE_SECRET_KEY?.trim()) return "STRIPE_SECRET_KEY isn't set on this server.";
  if (envFlag("RETRYHAWK_DRY_RUN")) return "RETRYHAWK_DRY_RUN is on for this server.";
  return null;
}

export async function recoveryMode(): Promise<RecoveryMode> {
  const s = await requireMerchant();
  const db = prisma();
  const sc = await accountScope();
  let conn = sc.connection;
  // Connections made before names were stored get theirs once, on first view.
  if (conn && !conn.displayName) {
    const name = await fetchAccountName(conn.externalAccountId);
    if (name) conn = await db.connection.update({ where: { id: conn.id }, data: { displayName: name } });
  }
  const [m, connected, planned] = await Promise.all([
    db.merchant.findUniqueOrThrow({ where: { id: s.merchant.id }, select: { dryRun: true, liveSince: true, plan: true, subscriptionStatus: true, creditBalance: true } }),
    db.connection.count({ where: { merchantId: s.merchant.id, status: "active" } }),
    db.scheduledJob.count({ where: { status: "scheduled", failedPayment: { ...(await accountScope()).payments, status: "active" } } }),
  ]);
  const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  return {
    practice: m.dryRun,
    effectiveDryRun: m.dryRun || isDryRun(),
    serverReason: serverReason(),
    liveSince: m.liveSince?.toISOString() ?? null,
    connected: connected > 0,
    canSwitch: s.user.role === "owner",
    emailReady: !!process.env.RESEND_API_KEY?.trim(),
    keyMode: key.startsWith("sk_live_") ? "live" : key ? "test" : null,
    planned,
    plan: m.plan,
    planActive: canRecover(m.subscriptionStatus),
    credits: m.creditBalance,
    account: conn ? { id: conn.externalAccountId, name: conn.displayName, livemode: conn.livemode } : null,
  };
}

const GAP_MS = 5 * 60_000;

/** Owner only. Starting recovery re-plans overdue steps so nobody gets a burst of messages. */
export async function setRecoveryMode(live: boolean): Promise<RecoveryMode> {
  const s = await requireOwner();
  const db = prisma();
  if (live) {
    const reason = serverReason();
    if (reason) throw new HttpError(`Recovery can't start yet: ${reason}`, 400);
    if (!canRecover(s.merchant.subscriptionStatus)) throw new HttpError("Choose a plan to start recovering. Everything up to here is free.", 402, "no_plan");
    if (!(await db.connection.count({ where: { merchantId: s.merchant.id, status: "active" } }))) throw new HttpError("Connect Stripe before starting recovery.", 400);

    // Steps that fell due while practising would all fire on the next run. Shift each
    // payment's remaining steps so the first one is a few minutes from now and the
    // spacing between steps stays the same.
    const now = Date.now();
    const payments = await db.failedPayment.findMany({
      where: { ...(await accountScope()).payments, status: "active" },
      select: { id: true, jobs: { where: { status: "scheduled" }, orderBy: { runAt: "asc" }, select: { id: true, runAt: true } } },
    });
    const updates = [];
    let shifted = 0;
    for (const p of payments) {
      const first = p.jobs[0];
      if (!first || first.runAt.getTime() >= now) continue;
      shifted++;
      const shift = now + GAP_MS - first.runAt.getTime();
      for (const j of p.jobs) updates.push(db.scheduledJob.update({ where: { id: j.id }, data: { runAt: new Date(j.runAt.getTime() + shift) } }));
    }
    await db.$transaction([
      ...updates,
      db.merchant.update({ where: { id: s.merchant.id }, data: { dryRun: false, liveSince: new Date() } }),
      db.auditLog.create({ data: { merchantId: s.merchant.id, actor: s.user.name, action: "recovery.started", entity: "merchant", entityId: s.merchant.id, meta: `${payments.length} payments in recovery; ${shifted} with overdue steps re-planned from now` } }),
    ]);
  } else {
    await db.$transaction([
      db.merchant.update({ where: { id: s.merchant.id }, data: { dryRun: true } }),
      db.auditLog.create({ data: { merchantId: s.merchant.id, actor: s.user.name, action: "recovery.paused", entity: "merchant", entityId: s.merchant.id, meta: "Back to practice mode" } }),
    ]);
  }
  await db.merchant.update({ where: { id: s.merchant.id }, data: { stripeChangedAt: new Date() } }).catch(() => null);
  return recoveryMode();
}
