import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_POLICY, DEFAULT_SEQUENCE_STEPS, buildPlan } from "@retryhawk/core";
import { prisma } from "@retryhawk/db";
import { OutOfCreditsError, addCredits, assertCanSpend, chargeCredits } from "./credits";
import { recordSuccessFee } from "./fees";
import { runDue } from "./runner";

// Integration tests against the retryhawk_test database (see vitest.config).
const db = prisma();
const M = "mrc_billing";
let n = 0;

async function setup(merchant: Partial<{ plan: string; subscriptionStatus: string | null; creditBalance: number; dryRun: boolean }> = {}) {
  await db.$executeRawUnsafe(`TRUNCATE "Merchant" CASCADE`);
  await db.merchant.create({ data: { id: M, name: "Billing Co", reviewPolicy: { ...DEFAULT_POLICY }, dryRun: false, stepsPerHour: 100, plan: "starter", subscriptionStatus: "active", creditBalance: 50, ...merchant } });
  await db.connection.create({ data: { merchantId: M, provider: "stripe", externalAccountId: "self" } });
}

async function payment(opts: { amount?: number; currency?: string; recoveredBy?: string; recovered?: boolean } = {}) {
  n++;
  const c = await db.customer.create({ data: { merchantId: M, provider: "stripe", externalId: `cus_b${n}`, email: `b${n}@example.com`, country: "US", timezone: "America/New_York" } });
  const failedAt = new Date("2026-12-07T15:00:00Z");
  return db.failedPayment.create({
    data: {
      merchantId: M, accountId: "self", customerId: c.id, provider: "stripe", externalInvoiceId: `in_b${n}`, amountMinor: opts.amount ?? 8000, currency: opts.currency ?? "USD",
      declineCode: "insufficient_funds", declineCategory: "SOFT", failedAt,
      ...(opts.recovered ? { status: "recovered", recoveredAt: new Date(), recoveredBy: opts.recoveredBy ?? "retry", recoveredAmountMinor: opts.amount ?? 8000 } : {}),
      jobs: { create: buildPlan({ failedAt, declineCode: "insufficient_funds", timezone: "America/New_York" }, DEFAULT_SEQUENCE_STEPS).map((j) => ({ stepId: j.stepId, type: j.type, label: j.label, runAt: j.runAt })) },
    },
  });
}

const live = () => {
  vi.stubEnv("RETRYHAWK_DRY_RUN", "false");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_not_called");
};
afterEach(() => vi.unstubAllEnvs());

describe("credits", () => {
  beforeEach(() => setup());

  it("records every change in the ledger with the balance after it", async () => {
    live();
    await addCredits(M, 600, "plan_grant");
    await chargeCredits({ id: M, dryRun: false }, "retry", undefined, "test");
    await chargeCredits({ id: M, dryRun: false }, "review");
    const entries = await db.creditEntry.findMany({ where: { merchantId: M }, orderBy: { at: "asc" } });
    expect(entries.map((e) => [e.reason, e.delta, e.balanceAfter])).toEqual([["plan_grant", 600, 650], ["retry", -1, 649], ["review", -3, 646]]);
    expect((await db.merchant.findUniqueOrThrow({ where: { id: M } })).creditBalance).toBe(646);
  });

  it("charges nothing in practice mode or server dry run", async () => {
    expect(await chargeCredits({ id: M, dryRun: true }, "retry")).toBeNull(); // practice mode
    expect(await chargeCredits({ id: M, dryRun: false }, "retry")).toBeNull(); // vitest runs with RETRYHAWK_DRY_RUN=true
    expect(await db.creditEntry.count()).toBe(0);
  });

  it("needs a plan and credits before work a person asks for", async () => {
    live();
    const base = { id: M, dryRun: false, creditBalance: 10 };
    await expect(assertCanSpend({ ...base, subscriptionStatus: null })).rejects.toThrow(/Choose a plan/);
    await expect(assertCanSpend({ ...base, subscriptionStatus: "active", creditBalance: 0 })).rejects.toBeInstanceOf(OutOfCreditsError);
    await expect(assertCanSpend({ ...base, subscriptionStatus: "trialing" })).resolves.toBeUndefined();
  });
});

describe("the engine and plans", () => {
  it("runs nothing without a paid plan", async () => {
    await setup({ subscriptionStatus: null, plan: "free" });
    await payment();
    expect((await runDue({ asOf: new Date("2027-03-01T00:00:00Z"), simulate: true })).claimed).toBe(0);
  });

  it("runs nothing when credits are used up", async () => {
    await setup({ creditBalance: 0 });
    await payment();
    expect((await runDue({ asOf: new Date("2027-03-01T00:00:00Z"), simulate: true })).claimed).toBe(0);
  });

  it("runs on a trial with credits", async () => {
    await setup({ subscriptionStatus: "trialing" });
    await payment();
    expect((await runDue({ asOf: new Date("2027-03-01T00:00:00Z"), simulate: true })).claimed).toBe(1);
  });
});

describe("success fee", () => {
  beforeEach(() => setup());

  it("waives the first $100, then charges the plan's percent", async () => {
    live();
    const a = await recordSuccessFee((await payment({ amount: 8000, recovered: true })).id); // $80, inside the waiver
    expect(a).toMatchObject({ usdCents: 8000, waivedCents: 8000, feeCents: 0, feePct: 4, status: "waived" });
    const b = await recordSuccessFee((await payment({ amount: 5000, recovered: true })).id); // $50: $20 waived, 4% of $30
    expect(b).toMatchObject({ waivedCents: 2000, feeCents: 120, status: "pending" });
    const c = await recordSuccessFee((await payment({ amount: 10000, recovered: true })).id); // $100 after the waiver: $4
    expect(c).toMatchObject({ waivedCents: 0, feeCents: 400 });
    expect((await db.merchant.findUniqueOrThrow({ where: { id: M } })).feeWaiverLeftCents).toBe(0);
  });

  it("charges nothing when the customer paid on their own", async () => {
    live();
    const f = await recordSuccessFee((await payment({ amount: 20000, recovered: true, recoveredBy: "organic" })).id);
    expect(f).toMatchObject({ feeCents: 0, status: "no_fee" });
    expect((await db.merchant.findUniqueOrThrow({ where: { id: M } })).feeWaiverLeftCents).toBe(10000);
  });

  it("is recorded once per payment", async () => {
    live();
    const p = await payment({ amount: 30000, recovered: true });
    const first = await recordSuccessFee(p.id);
    const again = await recordSuccessFee(p.id);
    expect(again?.id).toBe(first?.id);
    expect(await db.successFee.count({ where: { failedPaymentId: p.id } })).toBe(1);
  });

  it("charges nothing in practice mode", async () => {
    await setup({ dryRun: true });
    live();
    const f = await recordSuccessFee((await payment({ amount: 30000, recovered: true })).id);
    expect(f).toMatchObject({ feeCents: 0, status: "no_fee" });
  });
});
