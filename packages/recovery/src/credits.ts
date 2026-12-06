import { CREDIT_COST, canRecover, type CreditReason } from "@retryhawk/core";
import { prisma } from "@retryhawk/db";
import { isDryRunFor } from "./env";

// Credits: every change goes through here and lands in the CreditEntry ledger with the
// balance after it, so the balance summary can show exactly where each credit went.
// Only real work is charged: nothing in practice mode or dry run.

export class OutOfCreditsError extends Error {
  status = 402;
  reason = "out_of_credits";
  constructor() {
    super("You're out of credits. Buy more or upgrade your plan on Plan & billing to keep recovering.");
  }
}

export async function addCredits(merchantId: string, delta: number, reason: string, opts: { failedPaymentId?: string; note?: string } = {}) {
  const db = prisma();
  return db.$transaction(async (tx) => {
    const m = await tx.merchant.update({ where: { id: merchantId }, data: { creditBalance: { increment: delta } }, select: { creditBalance: true } });
    await tx.creditEntry.create({ data: { merchantId, delta, balanceAfter: m.creditBalance, reason, failedPaymentId: opts.failedPaymentId ?? null, note: opts.note ?? null } });
    return m.creditBalance;
  });
}

/** Spend credits for real work. Practice mode and dry run cost nothing. */
export async function chargeCredits(merchant: { id: string; dryRun: boolean }, reason: CreditReason, failedPaymentId?: string, note?: string) {
  if (isDryRunFor(merchant)) return null;
  return addCredits(merchant.id, -CREDIT_COST[reason], reason, { failedPaymentId, note });
}

/** Before work a person asks for: the company needs an active plan and credits left. */
export async function assertCanSpend(merchant: { id: string; dryRun: boolean; subscriptionStatus: string | null; creditBalance: number }) {
  if (isDryRunFor(merchant)) return;
  if (!canRecover(merchant.subscriptionStatus)) throw Object.assign(new Error("Choose a plan on Plan & billing to start recovering."), { status: 402, reason: "no_plan" });
  if (merchant.creditBalance <= 0) throw new OutOfCreditsError();
}
