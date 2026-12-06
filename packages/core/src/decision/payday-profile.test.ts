import { describe, expect, it } from "vitest";
import { blendedPaydayScore, buildPaydayProfile, describePaydayProfile, personalPaydayScore, type MoneyEvent } from "./payday-profile";
import { paydayScore } from "./time";

const NY = "America/New_York";
// Noon UTC is 7 or 8am in New York: the same calendar day.
const at = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 12));

describe("learning a customer's payday", () => {
  it("needs at least two good payments before claiming a pattern", () => {
    expect(buildPaydayProfile([{ at: at(2026, 3, 10), kind: "paid_after_retry" }], NY)).toBeNull();
    expect(buildPaydayProfile([{ at: at(2026, 3, 10), kind: "failed_no_funds" }, { at: at(2026, 4, 10), kind: "failed_no_funds" }], NY)).toBeNull();
  });

  it("finds someone paid around the 10th, which the US pattern (1st, 15th, month end) misses", () => {
    const events: MoneyEvent[] = [
      { at: at(2026, 6, 3), kind: "failed_no_funds" },
      { at: at(2026, 6, 10), kind: "paid_after_retry" },
      { at: at(2026, 7, 3), kind: "failed_no_funds" },
      { at: at(2026, 7, 11), kind: "paid_after_retry" },
      { at: at(2026, 8, 10), kind: "paid_after_retry" },
    ];
    const p = buildPaydayProfile(events, NY)!;
    expect(p.strong).toBe(3);
    expect(p.negative).toBe(2);
    expect(p.weight).toBeGreaterThanOrEqual(0.5);
    expect(describePaydayProfile(p)).toBe("usually has money around the 10th");
    // Thursday 10 Dec 2026 vs Thursday 3 Dec 2026
    expect(personalPaydayScore(p, 2026, 12, 10)).toBeGreaterThan(0.9);
    expect(personalPaydayScore(p, 2026, 12, 3)).toBeLessThan(0.1);
    // Blended: the 10th now beats the 3rd, though the US pattern alone rates them similarly.
    const tenth = blendedPaydayScore(2026, 12, 10, "US", p);
    const third = blendedPaydayScore(2026, 12, 3, "US", p);
    expect(tenth.personal).toBe(true);
    expect(tenth.score).toBeGreaterThan(third.score + 0.3);
    expect(paydayScore(2026, 12, 10, "US")).toBeLessThan(0.3);
  });

  it("treats month end and the 1st as neighbours", () => {
    const p = buildPaydayProfile(
      [
        { at: at(2026, 4, 30), kind: "paid_manually" },
        { at: at(2026, 5, 31), kind: "paid_after_retry" },
        { at: at(2026, 7, 1), kind: "paid_after_retry" },
      ],
      NY,
    )!;
    expect(describePaydayProfile(p)).toBe("usually has money around the end of the month");
    expect(personalPaydayScore(p, 2026, 12, 15)).toBeLessThan(0.1);
  });

  it("spots weekly or fortnightly earners by weekday", () => {
    // Fridays across different dates of the month
    const p = buildPaydayProfile(
      [
        { at: at(2026, 5, 8), kind: "paid_after_retry" },
        { at: at(2026, 6, 19), kind: "paid_after_retry" },
        { at: at(2026, 7, 31), kind: "paid_after_retry" },
        { at: at(2026, 9, 11), kind: "paid_after_retry" },
      ],
      NY,
    )!;
    expect(p.weekdayFocus).toBe(1);
    expect(describePaydayProfile(p)).toBe("usually has money on Fridays");
    expect(personalPaydayScore(p, 2026, 12, 4)).toBeGreaterThan(0.9); // a Friday
    expect(personalPaydayScore(p, 2026, 12, 2)).toBeLessThan(0.5); // a Wednesday
  });

  it("counts first-try payments for little and leans on the country pattern", () => {
    const p = buildPaydayProfile(
      [
        { at: at(2026, 9, 20), kind: "paid_first_try" },
        { at: at(2026, 10, 20), kind: "paid_first_try" },
      ],
      NY,
    )!;
    expect(p.weight).toBeLessThan(0.2);
    const r = blendedPaydayScore(2026, 12, 15, "US", p);
    expect(r.personal).toBe(false);
    expect(Math.abs(r.score - paydayScore(2026, 12, 15, "US"))).toBeLessThan(0.2);
  });

  it("without a profile, uses the country pattern unchanged", () => {
    expect(blendedPaydayScore(2026, 12, 15, "US", null)).toEqual({ score: paydayScore(2026, 12, 15, "US"), personal: false });
  });
});
