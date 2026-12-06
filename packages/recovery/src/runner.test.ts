import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_POLICY, DEFAULT_SEQUENCE_STEPS, buildPlan, classifyDecline } from "@retryhawk/core";
import { prisma } from "@retryhawk/db";
import { approveReview, expireReviews, manualAction, rejectReview, runDue, runNextStep } from "./runner";
import { byPriority } from "./priority";
import { ensureDefaultTemplates } from "./settings";
import { signPaymentLink, verifyPaymentLink } from "./links";
import { renderMessage } from "./messaging";

// Integration tests against the retryhawk_test database (see vitest.config).
// Dry-run mode: no Stripe key, so retries are recorded but never charged.

const MERCHANT = "mrc_test";
const db = prisma();

async function reset() {
  await db.$executeRawUnsafe(`TRUNCATE "Merchant" CASCADE`);
  await db.merchant.create({ data: { id: MERCHANT, name: "Test Co", reviewPolicy: { ...DEFAULT_POLICY }, dryRun: false, stepsPerHour: 1000, plan: "scale", subscriptionStatus: "active", creditBalance: 100000 } });
  await db.connection.create({ data: { merchantId: MERCHANT, provider: "stripe", externalAccountId: "self" } });
  await ensureDefaultTemplates(MERCHANT);
  await db.sequence.create({ data: { id: "seq_test", merchantId: MERCHANT, name: "Smart recovery", isDefault: true, appliesTo: ["SOFT", "UNKNOWN", "HARD", "FRAUD", "AUTH_REQUIRED"], endAction: "cancel", steps: DEFAULT_SEQUENCE_STEPS as unknown as object[] } });
}

let n = 0;
async function failed(opts: { code?: string; amount?: number; failedAt?: Date; email?: string | null; ltv?: number } = {}) {
  n++;
  const code = opts.code ?? "insufficient_funds";
  const failedAt = opts.failedAt ?? new Date("2026-12-07T15:00:00Z"); // Monday, 10am New York
  const customer = await db.customer.create({
    data: { merchantId: MERCHANT, provider: "stripe", externalId: `cus_${n}`, email: opts.email === null ? null : (opts.email ?? `c${n}@example.com`), name: `Customer ${n}`, country: "US", timezone: "America/New_York", ltvMinor: opts.ltv ?? 60000, tenureMonths: 6 },
  });
  const plan = buildPlan({ failedAt, declineCode: code, timezone: "America/New_York" }, DEFAULT_SEQUENCE_STEPS);
  return db.failedPayment.create({
    data: {
      merchantId: MERCHANT, accountId: "self", customerId: customer.id, provider: "stripe", externalInvoiceId: `in_${n}`, externalSubscriptionId: `sub_${n}`,
      amountMinor: opts.amount ?? 4900, currency: "USD", declineCode: code, declineCategory: classifyDecline(code).category,
      cardBrand: "visa", cardLast4: "4242", cardExpMonth: 8, cardExpYear: 2029, failedAt, sequenceId: "seq_test",
      jobs: { create: plan.map((j) => ({ stepId: j.stepId, type: j.type, label: j.label, runAt: j.runAt, smart: !!j.smart, templateKey: j.templateId ?? null })) },
    },
    include: { jobs: { orderBy: { runAt: "asc" } } },
  });
}

const FAR = new Date("2027-03-01T00:00:00Z");

beforeAll(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  delete process.env.STRIPE_SECRET_KEY;
});
beforeEach(reset);
afterAll(async () => {
  await db.$disconnect();
});

describe("running steps", () => {
  it("sends the day-0 reminder and records the message", async () => {
    const p = await failed();
    expect(await runNextStep(p.id, { asOf: FAR, onlyIfDue: true, simulate: true })).toBe("sent message by email");
    const msgs = await db.message.findMany({ where: { failedPaymentId: p.id } });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ channel: "email", status: "sent", kind: "message" });
    expect((await db.failedPayment.findUniqueOrThrow({ where: { id: p.id } })).messagesSent).toBe(1);
  });

  it("records a dry-run retry without charging", async () => {
    const p = await failed({ code: "generic_decline" });
    await runNextStep(p.id, { asOf: FAR, onlyIfDue: true, simulate: true }); // day-0 email
    const out = await runNextStep(p.id, { asOf: FAR, onlyIfDue: true, simulate: true });
    expect(out).toBe("retry (dry run)");
    const attempts = await db.retryAttempt.findMany({ where: { failedPaymentId: p.id } });
    expect(attempts).toHaveLength(1);
    expect(attempts[0].succeeded).toBe(false);
    expect((await db.failedPayment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("active");
  });

  it("never retries a hard decline, it asks for a new card", async () => {
    const p = await failed({ code: "expired_card" });
    for (let i = 0; i < 4; i++) await runNextStep(p.id, { asOf: FAR, onlyIfDue: true, simulate: true });
    expect(await db.retryAttempt.count({ where: { failedPaymentId: p.id } })).toBe(0);
    expect(await db.message.count({ where: { failedPaymentId: p.id, kind: "card_update_link" } })).toBeGreaterThan(0);
  });

  it("does nothing until a step is due", async () => {
    const p = await failed({ failedAt: new Date() });
    expect(await runNextStep(p.id, { asOf: new Date(Date.now() - 60_000), onlyIfDue: true })).toBe("nothing due");
  });

  it("skips a message when there is no email address", async () => {
    const p = await failed({ email: null });
    expect(await runNextStep(p.id, { asOf: FAR, onlyIfDue: true, simulate: true })).toMatch(/skipped/);
  });

  it("works through a whole sequence and ends it", async () => {
    const p = await failed({ code: "generic_decline" });
    for (let i = 0; i < 20; i++) await runDue({ asOf: FAR, simulate: true });
    const done = await db.failedPayment.findUniqueOrThrow({ where: { id: p.id } });
    expect(done.status).toBe("lost");
    expect(await db.scheduledJob.count({ where: { failedPaymentId: p.id, status: "scheduled" } })).toBe(0);
  });
});

describe("owner reviews", () => {
  async function heldRetry() {
    const p = await failed({ code: "generic_decline", amount: 59900 });
    await runNextStep(p.id, { asOf: FAR, onlyIfDue: true, simulate: true }); // email
    const out = await runNextStep(p.id, { asOf: FAR, onlyIfDue: true, simulate: true }); // $599 retry
    expect(out).toMatch(/^review requested/);
    return { p, review: await db.review.findFirstOrThrow({ where: { failedPaymentId: p.id, status: "pending" } }) };
  }

  it("holds a high value retry and blocks further steps until decided", async () => {
    const { p, review } = await heldRetry();
    const soon = new Date(review.createdAt.getTime() + 3_600_000); // an hour later, before the timeout
    expect(await runNextStep(p.id, { asOf: soon, onlyIfDue: true, simulate: true })).toBe("waiting for owner review");
    const s = await runDue({ asOf: soon, simulate: true });
    expect(s.results.find((r) => r.paymentId === p.id)).toBeUndefined();
    expect(await db.retryAttempt.count({ where: { failedPaymentId: p.id } })).toBe(0);
  });

  it("runs the retry once approved", async () => {
    const { p, review } = await heldRetry();
    expect(await approveReview(review.id, "Owner", "Checked")).toMatch(/^Approved/);
    expect(await db.retryAttempt.count({ where: { failedPaymentId: p.id } })).toBe(1);
    expect((await db.review.findUniqueOrThrow({ where: { id: review.id } })).status).toBe("approved");
    await expect(approveReview(review.id, "Owner")).rejects.toThrow(/already approved/);
  });

  it("applies the chosen alternative when rejected", async () => {
    const { p, review } = await heldRetry();
    await rejectReview(review.id, "Owner", 0); // send a card update email instead
    expect(await db.retryAttempt.count({ where: { failedPaymentId: p.id } })).toBe(0);
    expect(await db.message.count({ where: { failedPaymentId: p.id, kind: "card_update_link" } })).toBe(1);
  });

  it("falls back to a safe option on timeout, never a charge", async () => {
    const { p, review } = await heldRetry();
    expect(await expireReviews(new Date(review.expiresAt.getTime() + 1000))).toBe(1);
    expect((await db.review.findUniqueOrThrow({ where: { id: review.id } })).status).toBe("expired");
    expect(await db.retryAttempt.count({ where: { failedPaymentId: p.id } })).toBe(0);
  });

  it("asks before cancelling a valuable customer, and postponing really waits", async () => {
    const p = await failed({ code: "generic_decline", ltv: 900000 });
    await db.scheduledJob.updateMany({ where: { failedPaymentId: p.id }, data: { status: "cancelled" } });
    await db.failedPayment.update({ where: { id: p.id }, data: { messagesSent: 3, attempts: 2 } });
    expect(await runNextStep(p.id, { asOf: FAR, onlyIfDue: true })).toMatch(/review requested: Approve cancellation/);
    const review = await db.review.findFirstOrThrow({ where: { failedPaymentId: p.id } });
    await rejectReview(review.id, "Owner", 0); // give them 7 more days
    const after = await db.failedPayment.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.status).toBe("active");
    expect(after.nextDecisionAt!.getTime()).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    const s = await runDue({ asOf: new Date() });
    expect(s.results.find((r) => r.paymentId === p.id)).toBeUndefined();
  });
});

describe("concurrency", () => {
  it("never runs the same step twice when several workers run at once", async () => {
    for (let i = 0; i < 10; i++) await failed({ code: "generic_decline" });
    await Promise.all([runDue({ asOf: FAR, simulate: true, workerId: "a" }), runDue({ asOf: FAR, simulate: true, workerId: "b" }), runDue({ asOf: FAR, simulate: true, workerId: "c" })]);
    const perJob = await db.message.groupBy({ by: ["jobId"], _count: true });
    expect(perJob.every((g) => g._count === 1)).toBe(true);
    expect(await db.failedPayment.count({ where: { lockedBy: { not: null } } })).toBe(0);
  });
});

describe("manual actions", () => {
  it("refuses a manual retry on an expired card", async () => {
    const p = await failed({ code: "expired_card" });
    await expect(manualAction(p.id, { action: "retry_now" }, "Owner")).rejects.toThrow(/Not retried/);
  });
  it("pauses and resumes", async () => {
    const p = await failed();
    await manualAction(p.id, { action: "pause" }, "Owner");
    expect(await runNextStep(p.id, { asOf: FAR })).toMatch(/paused/);
    await manualAction(p.id, { action: "resume" }, "Owner");
    expect(await runNextStep(p.id, { asOf: FAR, simulate: true })).toBe("sent message by email");
  });
});

describe("links and copy", () => {
  it("signs and verifies update links", () => {
    const t = signPaymentLink("fp_123");
    expect(verifyPaymentLink(t)).toBe("fp_123");
    expect(verifyPaymentLink(t.replace("fp_123", "fp_124"))).toBeNull();
    expect(verifyPaymentLink("garbage")).toBeNull();
  });
  it("writes reminders without em dashes", () => {
    for (const kind of ["message", "card_update_link", "auth_link", "final"] as const) {
      const r = renderMessage({ kind, merchantName: "Northwind", customerName: "Olivia Kim", amountMinor: 4900, currency: "USD", planName: "Pro plan", cardLast4: "4242", link: "https://x" });
      expect(`${r.subject}${r.text}`).not.toMatch(/—/);
      expect(r.text).toContain("Hi Olivia,");
    }
  });
});

describe("disconnected accounts", () => {
  beforeEach(reset);

  it("stops all work when Stripe is disconnected, and picks up again after reconnecting", async () => {
    const p = await failed();
    const FAR = new Date(p.failedAt.getTime() + 60 * 86_400_000);
    await db.connection.updateMany({ where: { merchantId: MERCHANT }, data: { status: "revoked" } });

    const s = await runDue({ asOf: FAR, simulate: true });
    expect(s.results.find((r) => r.paymentId === p.id)).toBeUndefined();
    expect(await runNextStep(p.id, { asOf: FAR, simulate: true })).toBe("skipped: billing account disconnected");
    await expect(manualAction(p.id, { action: "retry_now" }, "Owner")).rejects.toThrow(/disconnected/);
    await expect(manualAction(p.id, { action: "send_reminder", channel: "email" }, "Owner")).rejects.toThrow(/disconnected/);
    expect(await db.retryAttempt.count({ where: { failedPaymentId: p.id } })).toBe(0);
    expect(await db.message.count({ where: { failedPaymentId: p.id } })).toBe(0);

    await db.connection.updateMany({ where: { merchantId: MERCHANT }, data: { status: "active" } });
    const again = await runDue({ asOf: FAR, simulate: true });
    expect(again.results.find((r) => r.paymentId === p.id)).toBeDefined();
  });
});

describe("practice mode", () => {
  beforeEach(reset);

  it("plans steps but runs nothing until the owner starts recovery", async () => {
    const p = await failed();
    const FAR = new Date(p.failedAt.getTime() + 60 * 86_400_000);
    await db.merchant.update({ where: { id: MERCHANT }, data: { dryRun: true } });

    const s = await runDue({ asOf: FAR, simulate: true });
    expect(s.results.find((r) => r.paymentId === p.id)).toBeUndefined();
    expect(await db.scheduledJob.count({ where: { failedPaymentId: p.id, status: "scheduled" } })).toBeGreaterThan(0);
    expect(await db.retryAttempt.count({ where: { failedPaymentId: p.id } })).toBe(0);
    expect(await db.message.count({ where: { failedPaymentId: p.id } })).toBe(0);

    await db.merchant.update({ where: { id: MERCHANT }, data: { dryRun: false } });
    const again = await runDue({ asOf: FAR, simulate: true });
    expect(again.results.find((r) => r.paymentId === p.id)).toBeDefined();
  });
});

describe("separate Stripe accounts", () => {
  beforeEach(reset);

  it("never runs a payment from an account that isn't the connected one", async () => {
    const p = await failed(); // belongs to account "self"
    const FAR = new Date(p.failedAt.getTime() + 60 * 86_400_000);
    // The company switched to another Stripe account: "self" is replaced, acct_other is active.
    await db.connection.updateMany({ where: { merchantId: MERCHANT }, data: { status: "replaced" } });
    await db.connection.create({ data: { merchantId: MERCHANT, provider: "stripe", externalAccountId: "acct_other", status: "active" } });

    const s = await runDue({ asOf: FAR, simulate: true });
    expect(s.results.find((r) => r.paymentId === p.id)).toBeUndefined();
    expect(await runNextStep(p.id, { asOf: FAR, simulate: true })).toBe("skipped: billing account disconnected");
    await expect(manualAction(p.id, { action: "retry_now" }, "Owner")).rejects.toThrow(/disconnected/);
    expect(await db.retryAttempt.count({ where: { failedPaymentId: p.id } })).toBe(0);

    // Reconnecting the original account brings its work back.
    await db.connection.updateMany({ where: { merchantId: MERCHANT, externalAccountId: "acct_other" }, data: { status: "replaced" } });
    await db.connection.updateMany({ where: { merchantId: MERCHANT, externalAccountId: "self" }, data: { status: "active" } });
    const again = await runDue({ asOf: FAR, simulate: true });
    expect(again.results.find((r) => r.paymentId === p.id)).toBeDefined();
  });
});

describe("hourly limit and priority", () => {
  beforeEach(reset);

  it("runs at most stepsPerHour steps an hour, most valuable first, and the rest later", async () => {
    await db.merchant.update({ where: { id: MERCHANT }, data: { stepsPerHour: 3 } });
    // amount and decline type decide the order: expected recovery = amount × likelihood
    const big = await failed({ amount: 50000, code: "insufficient_funds" }); // $500 × 0.6
    const auth = await failed({ amount: 30000, code: "authentication_required" }); // $300 × 0.7
    const mid = await failed({ amount: 20000, code: "insufficient_funds" }); // $200 × 0.6
    const small = await failed({ amount: 1000, code: "insufficient_funds" }); // $10 × 0.6
    const stolen = await failed({ amount: 90000, code: "stolen_card" }); // $900 × 0.05
    const FAR = new Date(big.failedAt.getTime() + 60 * 86_400_000);

    const first = await runDue({ asOf: FAR, simulate: true });
    expect(first.results.map((r) => r.paymentId)).toEqual([big.id, auth.id, mid.id]);

    // Same hour: the allowance is used up, nothing else runs.
    expect((await runDue({ asOf: FAR, simulate: true })).claimed).toBe(0);

    // An hour later the slots are free again and the next in line go.
    await db.scheduledJob.updateMany({ where: { doneAt: { not: null } }, data: { doneAt: new Date(Date.now() - 61 * 60_000) } });
    const next = await runDue({ asOf: FAR, simulate: true });
    expect(next.claimed).toBe(3);
    expect(next.results[0]?.paymentId).toBe(big.id); // still the most valuable, with steps left
    expect([stolen.id, small.id]).not.toContain(next.results[0]?.paymentId);
  });

  it("ranks by expected recovery, then oldest first", () => {
    const at = (d: number) => new Date(Date.UTC(2026, 11, d));
    const items = [
      { id: "small", amountMinor: 1000, currency: "USD", declineCategory: "SOFT", failedAt: at(1) },
      { id: "stolen", amountMinor: 90000, currency: "USD", declineCategory: "FRAUD", failedAt: at(1) },
      { id: "auth", amountMinor: 30000, currency: "USD", declineCategory: "AUTH_REQUIRED", failedAt: at(1) },
      { id: "big", amountMinor: 50000, currency: "USD", declineCategory: "SOFT", failedAt: at(1) },
      { id: "big-newer", amountMinor: 50000, currency: "USD", declineCategory: "SOFT", failedAt: at(3) },
      { id: "yen", amountMinor: 50000, currency: "JPY", declineCategory: "SOFT", failedAt: at(1) }, // ¥50,000 ≈ $330
    ];
    expect([...items].sort(byPriority).map((i) => i.id)).toEqual(["big", "big-newer", "auth", "yen", "stolen", "small"]);
  });
});
