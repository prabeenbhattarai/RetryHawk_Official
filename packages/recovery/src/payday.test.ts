import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_POLICY, decide, localParts } from "@retryhawk/core";
import { prisma } from "@retryhawk/db";
import { decisionContextFrom } from "./context";
import { refreshPaydayProfile } from "./payday";

// Integration tests against the retryhawk_test database (see vitest.config).
// No Stripe key in tests, so the profile is learned from RetryHawk's own records.

const db = prisma();
const M = "mrc_payday";
const NY = "America/New_York";
const at = (y: number, m: number, d: number, h = 15) => new Date(Date.UTC(y, m - 1, d, h)); // 10-11am New York

async function setup() {
  await db.$executeRawUnsafe(`TRUNCATE "Merchant" CASCADE`);
  await db.merchant.create({ data: { id: M, name: "Payday Co", reviewPolicy: { ...DEFAULT_POLICY }, dryRun: false } });
  const connection = await db.connection.create({ data: { merchantId: M, provider: "stripe", externalAccountId: "self" } });
  const customer = await db.customer.create({ data: { merchantId: M, provider: "stripe", externalId: "cus_pay", email: "sam@example.com", name: "Sam", country: "US", timezone: NY } });
  let n = 0;
  const pay = (failedAt: Date, extra: { recoveredAt?: Date; status?: "active" | "recovered" } = {}) =>
    db.failedPayment.create({
      data: {
        merchantId: M, accountId: "self", customerId: customer.id, provider: "stripe", externalInvoiceId: `in_pay_${++n}`, amountMinor: 4900, currency: "USD",
        declineCode: "insufficient_funds", declineCategory: "SOFT", failedAt, status: extra.status ?? "recovered", recoveredAt: extra.recoveredAt,
      },
    });
  return { connection, customer, pay };
}

describe("per-customer payday learning", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  it("learns from past recoveries and moves a retry to this customer's payday", async () => {
    // Failed mid-month for lack of funds; went through around the 22nd each time.
    await ctx.pay(at(2026, 8, 15), { recoveredAt: at(2026, 8, 22) });
    await ctx.pay(at(2026, 9, 15), { recoveredAt: at(2026, 9, 22) });
    await ctx.pay(at(2026, 10, 15), { recoveredAt: at(2026, 10, 22) });
    const current = await ctx.pay(at(2026, 12, 15), { status: "active" });

    const rows = async () => ({
      payment: current,
      customer: await db.customer.findUniqueOrThrow({ where: { id: ctx.customer.id } }),
      merchant: await db.merchant.findUniqueOrThrow({ where: { id: M } }),
      connection: ctx.connection,
      endAction: "cancel" as const,
      retriesLast30d: 0,
    });
    // A retry planned for Friday 18 Dec; Tuesday the 22nd is within the 4-day look-ahead.
    const runAt = at(2026, 12, 18, 14);
    const step = { kind: "retry" as const, label: "Smart retry", runAt, source: "sequence" as const, smart: true };
    const dayOf = (iso: string) => localParts(new Date(iso), NY).d;

    // Country pattern only (no history learned yet): Friday is a US payday, so it stays.
    expect(dayOf(decide(decisionContextFrom(await rows(), step, runAt)).runAt)).toBe(18);

    const profile = await refreshPaydayProfile(ctx.customer.id);
    expect(profile?.strong).toBe(3);
    expect(profile?.weight).toBeGreaterThanOrEqual(0.5);

    // With this customer's history: moved to the 22nd, and the reasoning says why.
    const d = decide(decisionContextFrom(await rows(), step, runAt));
    expect(dayOf(d.runAt)).toBe(22);
    expect(d.checks.find((c) => c.id === "payday")?.detail).toMatch(/this customer's payment history \(usually has money around the 22nd\)/);
  });

  it("keeps the stored profile for a week unless forced", async () => {
    await ctx.pay(at(2026, 8, 3), { recoveredAt: at(2026, 8, 10) });
    await ctx.pay(at(2026, 9, 3), { recoveredAt: at(2026, 9, 10) });
    const first = await refreshPaydayProfile(ctx.customer.id);
    await ctx.pay(at(2026, 10, 3), { recoveredAt: at(2026, 10, 10) });
    expect((await refreshPaydayProfile(ctx.customer.id))?.strong).toBe(first?.strong);
    expect((await refreshPaydayProfile(ctx.customer.id, { force: true }))?.strong).toBe(3);
  });

  it("stays on the country pattern without enough history", async () => {
    await ctx.pay(at(2026, 11, 3), { status: "active" });
    expect(await refreshPaydayProfile(ctx.customer.id)).toBeNull();
    expect((await db.customer.findUniqueOrThrow({ where: { id: ctx.customer.id } })).paydayProfile).toBeNull();
  });
});
