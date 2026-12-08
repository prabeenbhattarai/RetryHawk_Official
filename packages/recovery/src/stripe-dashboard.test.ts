import { describe, expect, it } from "vitest";
import { dailyActivity, settlementRates, toChargeLite, type ChargeLite } from "./stripe-dashboard";
import { computeStripeMetrics, type SubLite } from "./stripe-metrics";

const NOW = Date.UTC(2026, 11, 7, 2); // 7 Dec 2026, 1pm Sydney
const now = NOW / 1000;
const ago = (d: number) => Math.round(now - d * 86_400);
const TZ = "Australia/Sydney";

const charge = (o: Partial<ChargeLite>): ChargeLite => ({
  id: "ch", created: ago(2), status: "succeeded", captured: true, amount: 1000, amountCaptured: 1000, amountRefunded: 0, currency: "AUD", blocked: false, disputed: false, settle: { amount: 1000, net: 953, fee: 47, currency: "AUD" }, ...o,
});

const sum = (rows: ReturnType<typeof dailyActivity>, k: keyof (typeof rows)[number]) => rows.reduce((a, r) => a + (r[k] as number), 0);

describe("Stripe overview figures", () => {
  const charges: ChargeLite[] = [
    charge({ id: "a", amount: 2000, amountCaptured: 2000, settle: { amount: 2000, net: 1913, fee: 87, currency: "AUD" } }),
    charge({ id: "b", amount: 1500, amountCaptured: 1500, amountRefunded: 500, settle: { amount: 1500, net: 1426, fee: 74, currency: "AUD" } }),
    // A US$12 payment settled as A$18.24 (rate 1.52)
    charge({ id: "usd", currency: "USD", amount: 1200, amountCaptured: 1200, settle: { amount: 1824, net: 1734, fee: 90, currency: "AUD" } }),
    charge({ id: "blk", status: "failed", blocked: true, amount: 451, settle: null }),
    charge({ id: "fail", status: "failed", amount: 999, settle: null }),
    charge({ id: "auth", captured: false, amount: 700, amountCaptured: 0, settle: null }),
    charge({ id: "old", created: ago(500), amount: 99999, amountCaptured: 99999 }), // outside the window
  ];
  const fx = settlementRates(charges, "AUD");
  const rows = dailyActivity(charges, [ago(1), ago(3), ago(600)], { currency: "AUD", timeZone: TZ, fx, nowMs: NOW });

  it("takes exact exchange rates from Stripe's settlements", () => {
    expect(fx.USD).toBeCloseTo(1.52, 6);
  });

  it("gross volume is successful payments before refunds and fees", () => {
    expect(sum(rows, "gross")).toBe(2000 + 1500 + 1824);
  });

  it("net volume is gross minus fees and refunds", () => {
    expect(sum(rows, "fees")).toBe(87 + 74 + 90);
    expect(sum(rows, "refunded")).toBe(500);
    expect(sum(rows, "net")).toBe(5324 - 251 - 500);
  });

  it("splits payments like Stripe: succeeded, uncaptured, refunded, blocked, failed", () => {
    expect(sum(rows, "succeeded")).toBe(5324 - 500);
    expect(sum(rows, "uncaptured")).toBe(700);
    expect(sum(rows, "blocked")).toBe(451);
    expect(sum(rows, "failed")).toBe(999);
  });

  it("counts new customers by day in the account's time zone", () => {
    expect(sum(rows, "newCustomers")).toBe(2);
    expect(rows.at(-1)?.date).toBe("2026-12-07");
  });

  it("converts MRR at the account's own rate: US$12 a month is A$18.24", () => {
    const sub: SubLite = { id: "s", customer: "c", status: "active", created: ago(60), endedAt: null, trialEnd: null, periodEnd: ago(-20), cancelAtPeriodEnd: false, currency: "USD", periodAmount: 1200, monthlyAmount: 1200 };
    const m = computeStripeMetrics([sub], [], NOW, { currency: "AUD", timeZone: TZ, fx });
    expect(m.mrr).toBe(1824);
    expect(m.dailyMrr?.at(-1)).toEqual({ date: "2026-12-07", mrr: 1824 });
  });

  it("reads a Stripe charge with its settlement", () => {
    const c = toChargeLite({
      id: "ch_1", created: ago(1), status: "succeeded", captured: true, amount: 1200, amount_captured: 1200, amount_refunded: 0, currency: "usd",
      outcome: { type: "authorized" }, disputed: false, balance_transaction: { amount: 1824, net: 1734, fee: 90, currency: "aud" },
    } as never);
    expect(c).toMatchObject({ currency: "USD", blocked: false, settle: { amount: 1824, net: 1734, fee: 90, currency: "AUD" } });
  });
});
