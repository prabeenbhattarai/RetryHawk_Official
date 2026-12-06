import { describe, expect, it } from "vitest";
import { CREDIT_COST, FEE_WAIVER_USD_CENTS, PLANS, canRecover, monthlyCredits, planOf, successFee } from "./billing";

describe("plans", () => {
  it("free can't recover, paid plans scale up", () => {
    expect(planOf(undefined).id).toBe("free");
    expect(planOf("nonsense").id).toBe("free");
    expect(PLANS.starter.priceCents).toBe(2900);
    expect(PLANS.growth.credits).toBeGreaterThan(PLANS.starter.credits);
    expect(PLANS.scale.feePct).toBeLessThan(PLANS.growth.feePct);
    expect(canRecover("active")).toBe(true);
    expect(canRecover("trialing")).toBe(true);
    expect(canRecover("past_due")).toBe(false);
    expect(canRecover(null)).toBe(false);
  });

  it("decisions cost more than automatic steps", () => {
    expect(CREDIT_COST.decision).toBeGreaterThan(CREDIT_COST.retry);
    expect(CREDIT_COST.review).toBeGreaterThan(CREDIT_COST.decision);
  });
});

describe("success fee", () => {
  it("waives the first $100 recovered, then charges the plan's percent", () => {
    // $80 recovered: fully inside the waiver
    const a = successFee(8000, "USD", 4, FEE_WAIVER_USD_CENTS);
    expect(a).toEqual({ usdCents: 8000, waived: 8000, feeCents: 0, waiverLeftAfter: 2000 });
    // next $50: $20 waived, 4% of $30 = $1.20
    const b = successFee(5000, "USD", 4, a.waiverLeftAfter);
    expect(b).toEqual({ usdCents: 5000, waived: 2000, feeCents: 120, waiverLeftAfter: 0 });
    // after the waiver: 2.5% of $49 = $1.23 (rounded)
    expect(successFee(4900, "USD", 2.5, 0).feeCents).toBe(123);
  });

  it("converts other currencies to USD first", () => {
    const f = successFee(10000, "AUD", 4, 0);
    expect(f.usdCents).toBeGreaterThan(5000);
    expect(f.usdCents).toBeLessThan(9000);
    expect(f.feeCents).toBe(Math.round(f.usdCents * 0.04));
  });
});

describe("monthly credits", () => {
  it("adds the plan's credits and rolls over at most one month", () => {
    expect(monthlyCredits(PLANS.starter, 0)).toEqual({ rollover: 0, newBalance: 600, expired: 0 });
    expect(monthlyCredits(PLANS.starter, 250)).toEqual({ rollover: 250, newBalance: 850, expired: 0 });
    expect(monthlyCredits(PLANS.starter, 900)).toEqual({ rollover: 600, newBalance: 1200, expired: 300 });
    expect(monthlyCredits(PLANS.starter, -5).newBalance).toBe(600);
  });
});
