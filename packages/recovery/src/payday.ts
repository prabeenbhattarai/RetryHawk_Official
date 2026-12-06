import { buildPaydayProfile, timezoneForCountry, type MoneyEvent, type PaydayProfile } from "@retryhawk/core";
import { Prisma, prisma } from "@retryhawk/db";
import { stripe, stripeAccountOpts } from "./env";

// Learns when one customer's money usually arrives, from:
//  - their invoices in Stripe over the last year (read-only): paid after a retry or by
//    hand is strong evidence, paid first time is weak evidence,
//  - RetryHawk's own records: payments it recovered (strong) and "insufficient funds"
//    failures (evidence against that day).
// Rebuilt at most weekly, and straight after a recovery.

const WEEK = 7 * 86_400_000;
const NO_FUNDS = new Set(["insufficient_funds", "withdrawal_count_limit_exceeded"]);

export async function refreshPaydayProfile(customerId: string, opts: { force?: boolean } = {}): Promise<PaydayProfile | null> {
  const db = prisma();
  const c = await db.customer.findUnique({
    where: { id: customerId },
    include: { failedPayments: { select: { externalInvoiceId: true, accountId: true, declineCode: true, failedAt: true, recoveredAt: true }, orderBy: { failedAt: "desc" }, take: 50 } },
  });
  if (!c) return null;
  const existing = (c.paydayProfile as PaydayProfile | null) ?? null;
  if (!opts.force && existing && Date.now() - new Date(existing.updatedAt).getTime() < WEEK) return existing;

  const events: MoneyEvent[] = [];
  const counted = new Set<string>();
  for (const f of c.failedPayments) {
    if (NO_FUNDS.has(f.declineCode)) events.push({ at: f.failedAt, kind: "failed_no_funds" });
    if (f.recoveredAt) {
      events.push({ at: f.recoveredAt, kind: "paid_after_retry" });
      counted.add(f.externalInvoiceId);
    }
  }

  // Stripe history for this customer, on the account their payments came from.
  const accountId = c.failedPayments[0]?.accountId;
  let s: ReturnType<typeof stripe> = null;
  try {
    s = stripe();
  } catch {
    s = null; // e.g. a live key not yet allowed: learn from local records only
  }
  if (s && accountId) {
    try {
      const since = Math.floor(Date.now() / 1000) - 400 * 86_400;
      const invoices = await s.invoices.list({ customer: c.externalId, created: { gte: since }, limit: 100 }, stripeAccountOpts(accountId)).autoPagingToArray({ limit: 100 });
      for (const inv of invoices) {
        const paidAt = inv.status_transitions?.paid_at;
        if (inv.status !== "paid" || !paidAt || !inv.id || counted.has(inv.id) || inv.amount_paid <= 0) continue;
        const kind = inv.attempt_count > 1 ? "paid_after_retry" : inv.collection_method === "send_invoice" ? "paid_manually" : "paid_first_try";
        events.push({ at: new Date(paidAt * 1000), kind });
      }
    } catch (e) {
      console.warn("[payday] couldn't read Stripe history for", c.externalId, e instanceof Error ? e.message : e);
    }
  }

  const tz = c.timezone ?? timezoneForCountry(c.country, "UTC");
  const profile = buildPaydayProfile(events, tz);
  await db.customer.update({ where: { id: c.id }, data: { paydayProfile: profile ? (profile as unknown as Prisma.InputJsonValue) : Prisma.JsonNull } });
  return profile;
}
