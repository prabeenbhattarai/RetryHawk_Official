import { approxUsd, canRecover, planOf, successFee } from "@retryhawk/core";
import { prisma } from "@retryhawk/db";
import { isDryRunFor, stripe } from "./env";

// RetryHawk's success fee on a payment it recovered.
// - Only when RetryHawk did something (a retry, a reminder, a card-update or
//   authentication link). A customer who paid on their own costs nothing.
// - The first $100 a company recovers is fee-free.
// - Charged in USD on the company's next RetryHawk invoice (a pending invoice item
//   on its billing customer), and recorded with the full calculation either way.

const NO_FEE = new Set(["organic", "manual", "provider"]);

export async function recordSuccessFee(paymentId: string) {
  const db = prisma();
  const existing = await db.successFee.findUnique({ where: { failedPaymentId: paymentId } });
  if (existing) return existing;
  const p = await db.failedPayment.findUnique({ where: { id: paymentId }, include: { merchant: true } });
  if (!p || p.status !== "recovered" || !p.recoveredAt) return null;
  const m = p.merchant;
  const plan = planOf(m.plan);
  const recoveredBy = p.recoveredBy ?? "organic";
  const amountMinor = p.recoveredAmountMinor ?? p.amountMinor;
  const base = { merchantId: m.id, failedPaymentId: p.id, recoveredAt: p.recoveredAt, amountMinor, currency: p.currency, plan: plan.id, recoveredBy };

  // No fee: the customer paid on their own, or recovery wasn't running for real.
  if (NO_FEE.has(recoveredBy) || isDryRunFor(m) || !canRecover(m.subscriptionStatus) || plan.feePct === 0) {
    const usdCents = Math.round(approxUsd(amountMinor, p.currency) * 100);
    return db.successFee.create({ data: { ...base, usdCents, feePct: 0, waivedCents: 0, feeCents: 0, status: "no_fee" } });
  }

  // Fee with the waiver, updated atomically so two recoveries can't both use the same $100.
  const fee = await db.$transaction(async (tx) => {
    const fresh = await tx.merchant.findUniqueOrThrow({ where: { id: m.id }, select: { feeWaiverLeftCents: true } });
    const f = successFee(amountMinor, p.currency, plan.feePct, fresh.feeWaiverLeftCents);
    await tx.merchant.update({ where: { id: m.id }, data: { feeWaiverLeftCents: f.waiverLeftAfter } });
    return tx.successFee.create({
      data: { ...base, usdCents: f.usdCents, feePct: plan.feePct, waivedCents: f.waived, feeCents: f.feeCents, status: f.feeCents === 0 ? "waived" : "pending" },
    });
  });
  if (fee.feeCents === 0 || !m.billingCustomerId) return fee;

  // Add it to the company's next RetryHawk invoice.
  try {
    const s = stripe();
    if (!s) return fee;
    const item = await s.invoiceItems.create({
      customer: m.billingCustomerId,
      currency: "usd",
      amount: fee.feeCents,
      description: `Success fee ${fee.feePct}% on ${(amountMinor / 100).toFixed(2)} ${p.currency} recovered (invoice ${p.externalInvoiceId})`,
      metadata: { retryhawk_merchant: m.id, failed_payment: p.id },
    });
    return db.successFee.update({ where: { id: fee.id }, data: { status: "billed", stripeInvoiceItemId: item.id } });
  } catch (e) {
    console.error("[success fee] couldn't add to invoice", p.id, e instanceof Error ? e.message : e);
    return fee;
  }
}
