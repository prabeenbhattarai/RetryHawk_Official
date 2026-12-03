import { describe, expect, it } from "vitest";
import { DEFAULT_SEQUENCE_STEPS, buildPlan, pickSequence } from "./planner";
import { approxUsd, timezoneForCountry, toMajor } from "./geo";
import { localParts } from "./decision/time";

const failedAt = new Date("2026-12-09T03:00:00Z");

describe("buildPlan", () => {
  it("keeps retries for soft declines and sorts by time", () => {
    const jobs = buildPlan({ failedAt, declineCode: "insufficient_funds", timezone: "America/New_York" }, DEFAULT_SEQUENCE_STEPS);
    expect(jobs.some((j) => j.type === "retry")).toBe(true);
    for (let i = 1; i < jobs.length; i++) expect(jobs[i].runAt.getTime()).toBeGreaterThanOrEqual(jobs[i - 1].runAt.getTime());
  });
  it("drops every retry for hard declines", () => {
    const jobs = buildPlan({ failedAt, declineCode: "expired_card", timezone: "Europe/London" }, DEFAULT_SEQUENCE_STEPS);
    expect(jobs.some((j) => j.type === "retry")).toBe(false);
    expect(jobs.length).toBeGreaterThan(0);
  });
  it("schedules retries at 9am and messages at 10am local time", () => {
    const jobs = buildPlan({ failedAt, declineCode: "generic_decline", timezone: "Australia/Sydney" }, DEFAULT_SEQUENCE_STEPS);
    const retry = jobs.find((j) => j.type === "retry")!;
    const email = jobs.find((j) => j.type === "email" && j.stepId !== "s1")!;
    expect(localParts(retry.runAt, "Australia/Sydney").h).toBe(9);
    expect(localParts(email.runAt, "Australia/Sydney").h).toBe(10);
  });
  it("sends the first email a minute after the failure", () => {
    const jobs = buildPlan({ failedAt, declineCode: "generic_decline", timezone: "UTC" }, DEFAULT_SEQUENCE_STEPS);
    expect(jobs[0].runAt.getTime() - failedAt.getTime()).toBe(60_000);
  });
});

describe("pickSequence", () => {
  const seqs = [
    { id: "default", active: true, isDefault: true, appliesTo: ["SOFT", "UNKNOWN"] },
    { id: "hard", active: true, isDefault: false, appliesTo: ["HARD", "FRAUD"] },
    { id: "vip", active: true, isDefault: false, appliesTo: ["SOFT"], minAmountUsd: 300 },
    { id: "off", active: false, isDefault: false, appliesTo: ["AUTH_REQUIRED"] },
  ];
  it("routes by decline group", () => expect(pickSequence(seqs, "HARD", 50)?.id).toBe("hard"));
  it("prefers the high value sequence", () => expect(pickSequence(seqs, "SOFT", 500)?.id).toBe("vip"));
  it("ignores inactive sequences and falls back to the default", () => expect(pickSequence(seqs, "AUTH_REQUIRED", 50)?.id).toBe("default"));
});

describe("geo", () => {
  it("handles zero-decimal currencies", () => {
    expect(toMajor(1000, "JPY")).toBe(1000);
    expect(toMajor(1000, "USD")).toBe(10);
  });
  it("approximates USD", () => expect(approxUsd(10000, "AUD")).toBe(66));
  it("falls back to UTC for unknown countries", () => expect(timezoneForCountry("ZZ")).toBe("UTC"));
});
