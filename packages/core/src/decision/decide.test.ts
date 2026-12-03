import { describe, expect, it } from "vitest";
import { decide } from "./decide";
import { bestRetryTime, localParts, nextAllowedTime, paydayScore, zonedToUtc } from "./time";
import { interpretAdvice } from "./network";
import { DEFAULT_POLICY, type DecisionContext } from "./types";

// Tuesday 15 Dec 2026, 10:00 in New York: a payday, in daytime.
const NOW = new Date("2026-12-15T15:00:00Z");

type Overrides = { [K in keyof DecisionContext]?: Partial<DecisionContext[K]> };

function ctx(o: Overrides = {}): DecisionContext {
  const base: DecisionContext = {
    now: NOW,
    step: { kind: "retry", label: "Smart retry #1", runAt: NOW, source: "sequence", smart: true },
    invoice: { status: "open", amount: 4900, currency: "USD", amountUsd: 49, declineCode: "insufficient_funds", networkAdvice: null, failedAt: new Date("2026-12-12T15:00:00Z") },
    subscription: { status: "past_due", endAction: "cancel" },
    customer: { country: "US", timezone: "America/New_York", ltvUsd: 600, tenureMonths: 8, priorFailures12m: 0, openDispute: false, doNotContact: false, consent: { email: true, sms: true, whatsapp: true } },
    card: { brand: "visa", funding: "credit", expMonth: 8, expYear: 2028 },
    history: { retriesLast30d: 1, messagesSent: 1 },
    merchant: { retryMode: "own", providerRetriesEnabled: false, policy: DEFAULT_POLICY },
  };
  const out = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(o)) out[k] = { ...(base as unknown as Record<string, object>)[k], ...(v as object) };
  return out as unknown as DecisionContext;
}

const checkOf = (d: ReturnType<typeof decide>, id: string) => d.checks.find((c) => c.id === id);

describe("nothing to collect", () => {
  it("stops when the invoice is already paid", () => {
    const d = decide(ctx({ invoice: { status: "paid" } }));
    expect(d.action).toBe("stop");
    expect(d.requiresApproval).toBe(false);
  });
  it("stops when the invoice was voided", () => {
    expect(decide(ctx({ invoice: { status: "void" } })).action).toBe("stop");
  });
  it("stops when the subscription is already cancelled", () => {
    expect(decide(ctx({ subscription: { status: "canceled" } })).action).toBe("stop");
  });
});

describe("customer safety", () => {
  it("holds everything and asks the owner when there is an open dispute", () => {
    const d = decide(ctx({ customer: { openDispute: true } }));
    expect(d.action).toBe("hold");
    expect(d.requiresApproval).toBe(true);
    expect(d.approvalReasons[0]).toMatch(/dispute/);
    expect(d.alternatives.some((a) => a.safe)).toBe(true);
  });
  it("does not ask for approval on a dispute when the policy says so", () => {
    const d = decide(ctx({ customer: { openDispute: true }, merchant: { policy: { ...DEFAULT_POLICY, requireApprovalOnDispute: false } } }));
    expect(d.action).toBe("hold");
    expect(d.requiresApproval).toBe(false);
  });
});

describe("retries: the happy path", () => {
  it("retries a soft decline on payday during the day without asking", () => {
    const d = decide(ctx());
    expect(d.action).toBe("retry");
    expect(d.requiresApproval).toBe(false);
    expect(d.risk.level).toBe("low");
    expect(checkOf(d, "retry_allowed")?.status).toBe("pass");
  });
  it("skips retries in messaging-only mode", () => {
    expect(decide(ctx({ merchant: { retryMode: "messaging_only" } })).action).toBe("skip_step");
  });
});

describe("retries: hard rules turn a retry into something safer", () => {
  it("never retries a stolen card", () => {
    const d = decide(ctx({ invoice: { declineCode: "stolen_card" } }));
    expect(d.action).toBe("card_update_link");
    expect(checkOf(d, "retry_allowed")?.status).toBe("fail");
  });
  it("asks the owner before contacting a high value stolen card", () => {
    const d = decide(ctx({ invoice: { declineCode: "lost_card", amountUsd: 900, amount: 90000 } }));
    expect(d.action).toBe("card_update_link");
    expect(d.requiresApproval).toBe(true);
  });
  it("asks for a new card on a hard decline", () => {
    expect(decide(ctx({ invoice: { declineCode: "incorrect_number" } })).action).toBe("card_update_link");
  });
  it("asks for a new card when the card has expired, even on a soft code", () => {
    const d = decide(ctx({ card: { expMonth: 11, expYear: 2026 } }));
    expect(d.action).toBe("card_update_link");
    expect(checkOf(d, "retry_allowed")?.detail).toMatch(/expired/);
  });
  it("sends an authentication link when the bank wants 3DS", () => {
    expect(decide(ctx({ invoice: { declineCode: "authentication_required" } })).action).toBe("auth_link");
  });
  it("respects Mastercard advice 03 (do not try again)", () => {
    const d = decide(ctx({ card: { brand: "mastercard" }, invoice: { networkAdvice: "03" } }));
    expect(d.action).toBe("card_update_link");
    expect(checkOf(d, "network_advice")?.status).toBe("fail");
  });
  it("waits 72 hours after the decline for Mastercard advice 02", () => {
    const failedAt = new Date("2026-12-15T12:00:00Z");
    const d = decide(ctx({ card: { brand: "mastercard" }, invoice: { networkAdvice: "02", failedAt } }));
    expect(d.action).toBe("defer");
    expect(new Date(d.runAt).getTime()).toBeGreaterThanOrEqual(failedAt.getTime() + 72 * 3_600_000);
  });
  it("needs authentication for large Indian e-mandate charges", () => {
    const d = decide(ctx({ customer: { country: "IN", timezone: "Asia/Kolkata" }, invoice: { currency: "INR", amount: 2_000_000, amountUsd: 240 } }));
    expect(d.action).toBe("auth_link");
  });
  it("stops retrying at the Visa network limit", () => {
    const d = decide(ctx({ history: { retriesLast30d: 15 } }));
    expect(d.action).toBe("card_update_link");
    expect(checkOf(d, "network_limit")?.status).toBe("fail");
  });
  it("stops retrying at the merchant's own limit", () => {
    const d = decide(ctx({ history: { retriesLast30d: 8 } }));
    expect(d.action).toBe("card_update_link");
    expect(checkOf(d, "retry_cap")?.status).toBe("fail");
  });
  it("warns and adds risk when close to the limit", () => {
    const d = decide(ctx({ history: { retriesLast30d: 6 } }));
    expect(d.action).toBe("retry");
    expect(checkOf(d, "retry_cap")?.status).toBe("warn");
    expect(d.risk.factors.some((f) => f.label.includes("retry limit"))).toBe(true);
  });
});

describe("retries: risky charges go to the owner", () => {
  it("asks when provider retries are also on", () => {
    const d = decide(ctx({ merchant: { providerRetriesEnabled: true } }));
    expect(d.action).toBe("retry");
    expect(d.requiresApproval).toBe(true);
    expect(d.approvalReasons.join(" ")).toMatch(/twice/);
  });
  it("asks for invoices above the review threshold", () => {
    const d = decide(ctx({ invoice: { amountUsd: 399, amount: 39900 } }));
    expect(d.requiresApproval).toBe(true);
    expect(d.approveLabel).toBe("Approve retry of $399");
  });
  it("does not ask just below the threshold", () => {
    expect(decide(ctx({ invoice: { amountUsd: 299, amount: 29900 } })).requiresApproval).toBe(false);
  });
  it("scores very high value invoices higher", () => {
    const d = decide(ctx({ invoice: { amountUsd: 1200, amount: 120000 } }));
    expect(d.risk.factors.find((f) => f.label === "Very high value invoice")?.points).toBe(35);
  });
  it("asks when the invoice amount changed after the failure", () => {
    expect(decide(ctx({ invoice: { amountChangedSinceFailure: true } })).requiresApproval).toBe(true);
  });
  it("asks before charging someone who asked to cancel", () => {
    expect(decide(ctx({ subscription: { status: "cancel_at_period_end" } })).requiresApproval).toBe(true);
  });
  it("asks when the decline code is unknown (low confidence)", () => {
    const d = decide(ctx({ invoice: { declineCode: "some_new_code" } }));
    expect(d.confidence).toBeLessThan(DEFAULT_POLICY.minConfidence);
    expect(d.requiresApproval).toBe(true);
  });
  it("asks once the risk score reaches the configured level", () => {
    const policy = { ...DEFAULT_POLICY, approvalFromRisk: "medium" as const };
    const d = decide(ctx({ history: { retriesLast30d: 6 }, customer: { priorFailures12m: 4 }, merchant: { policy } }));
    expect(d.risk.level).toBe("medium");
    expect(d.requiresApproval).toBe(true);
    expect(d.approvalReasons[0]).toMatch(/Risk score/);
  });
  it("offers safe alternatives for a held retry", () => {
    const d = decide(ctx({ merchant: { providerRetriesEnabled: true } }));
    expect(d.alternatives[0]).toMatchObject({ action: "card_update_link", safe: true });
  });
});

describe("manual actions by the owner", () => {
  it("never asks the owner to approve their own retry", () => {
    const d = decide(ctx({ step: { source: "manual" }, invoice: { amountUsd: 5000, amount: 500000 } }));
    expect(d.action).toBe("retry");
    expect(d.requiresApproval).toBe(false);
  });
  it("still applies hard rules to a manual retry", () => {
    expect(decide(ctx({ step: { source: "manual" }, invoice: { declineCode: "expired_card" } })).action).toBe("card_update_link");
  });
  it("runs a manual retry immediately, even at night", () => {
    const night = new Date("2026-12-15T05:00:00Z"); // midnight in New York
    const d = decide({ ...ctx({ step: { source: "manual", runAt: night } }), now: night });
    expect(d.action).toBe("retry");
  });
});

describe("timing", () => {
  it("moves a retry out of the customer's night", () => {
    const night = new Date("2026-12-15T07:00:00Z"); // 02:00 New York
    const d = decide({ ...ctx({ step: { runAt: night } }), now: night });
    expect(d.action).toBe("defer");
    expect(localParts(new Date(d.runAt), "America/New_York").h).toBe(9);
  });
  it("moves an insufficient-funds retry to a likely payday", () => {
    const wed = new Date("2026-12-09T15:00:00Z"); // Wed 9 Dec, 10:00 New York
    const d = decide({ ...ctx({ step: { runAt: wed } }), now: wed });
    expect(d.action).toBe("defer");
    const p = localParts(new Date(d.runAt), "America/New_York");
    expect(paydayScore(p.y, p.m, p.d, "US")).toBeGreaterThan(paydayScore(2026, 12, 9, "US"));
  });
  it("does not move other decline codes for payday", () => {
    const wed = new Date("2026-12-09T15:00:00Z");
    expect(decide({ ...ctx({ step: { runAt: wed }, invoice: { declineCode: "generic_decline" } }), now: wed }).action).toBe("retry");
  });
});

describe("messages", () => {
  const msg = (o: Overrides = {}) => ctx({ ...o, step: { kind: "email", label: "Second reminder", ...(o.step ?? {}) } });

  it("sends a normal reminder for a soft decline", () => {
    const d = decide(msg());
    expect(d.action).toBe("message");
    expect(d.channel).toBe("email");
  });
  it("skips customers who asked not to be contacted", () => {
    expect(decide(msg({ customer: { doNotContact: true } })).action).toBe("skip_step");
  });
  it("stops after the message limit", () => {
    expect(decide(msg({ history: { messagesSent: 6 } })).action).toBe("skip_step");
  });
  it("falls back to email when there is no SMS consent", () => {
    const d = decide(msg({ step: { kind: "sms" }, customer: { consent: { email: true, sms: false, whatsapp: false } } }));
    expect(d.channel).toBe("email");
    expect(checkOf(d, "consent")?.status).toBe("warn");
  });
  it("skips when there is no consent for any channel", () => {
    expect(decide(msg({ customer: { consent: { email: false, sms: false, whatsapp: false } } })).action).toBe("skip_step");
  });
  it("sends a card update link for hard declines", () => {
    expect(decide(msg({ invoice: { declineCode: "expired_card" } })).action).toBe("card_update_link");
  });
  it("sends an authentication link for 3DS declines", () => {
    expect(decide(msg({ invoice: { declineCode: "authentication_required" } })).action).toBe("auth_link");
  });
  it("holds a night-time message until morning", () => {
    const night = new Date("2026-12-15T04:00:00Z"); // 23:00 New York
    const d = decide({ ...msg({ step: { runAt: night } }), now: night });
    expect(d.action).toBe("defer");
  });
});

describe("ending recovery", () => {
  const end = (o: Overrides = {}) => ctx({ ...o, step: { kind: "end", label: "End of sequence" }, history: { retriesLast30d: 3, messagesSent: 4, ...(o.history ?? {}) } });

  it("cancels a small, ordinary subscription without asking", () => {
    const d = decide(end());
    expect(d.action).toBe("end_sequence");
    expect(d.endAction).toBe("cancel");
    expect(d.requiresApproval).toBe(false);
  });
  it("asks before cancelling a high lifetime value customer", () => {
    const d = decide(end({ customer: { ltvUsd: 5000 } }));
    expect(d.requiresApproval).toBe(true);
    expect(d.approveLabel).toBe("Approve cancellation");
    expect(d.alternatives.map((a) => a.label)).toContain("Pause the subscription instead of cancelling");
  });
  it("asks before cancelling a long-standing customer", () => {
    expect(decide(end({ customer: { tenureMonths: 30 } })).requiresApproval).toBe(true);
  });
  it("asks before giving up on a high value invoice", () => {
    expect(decide(end({ invoice: { amountUsd: 450, amount: 45000 } })).requiresApproval).toBe(true);
  });
  it("asks when nothing was ever attempted", () => {
    const d = decide(end({ history: { retriesLast30d: 0, messagesSent: 0 } }));
    expect(d.requiresApproval).toBe(true);
    expect(checkOf(d, "attempted")?.status).toBe("fail");
  });
  it("does not ask for a pause end action on an ordinary customer", () => {
    expect(decide(end({ subscription: { endAction: "pause" } })).requiresApproval).toBe(false);
  });
});

describe("every decision is explained", () => {
  it("always returns checks, a summary and a version", () => {
    for (const code of ["insufficient_funds", "expired_card", "stolen_card", "authentication_required", "unknown_x"]) {
      const d = decide(ctx({ invoice: { declineCode: code } }));
      expect(d.checks.length).toBeGreaterThan(2);
      expect(d.summary.length).toBeGreaterThan(5);
      expect(d.version).toMatch(/\d/);
      expect(d.summary).not.toMatch(/—/); // no em dashes in customer-facing copy
    }
  });
});

describe("time helpers", () => {
  it("converts local wall time to UTC across timezones", () => {
    const at = zonedToUtc(2026, 12, 15, 9, 0, "Australia/Sydney");
    expect(localParts(at, "Australia/Sydney")).toMatchObject({ y: 2026, m: 12, d: 15, h: 9, min: 0 });
  });
  it("handles daylight saving in New York", () => {
    const at = zonedToUtc(2026, 7, 1, 9, 0, "America/New_York");
    expect(at.toISOString()).toBe("2026-07-01T13:00:00.000Z");
  });
  it("moves quiet-hour times to the next morning", () => {
    const late = new Date("2026-12-15T03:30:00Z"); // 22:30 New York
    const next = nextAllowedTime(late, "America/New_York", 21, 8);
    expect(localParts(next, "America/New_York")).toMatchObject({ d: 15, h: 8 });
  });
  it("scores the 15th as a US payday and a random Wednesday low", () => {
    expect(paydayScore(2026, 12, 15, "US")).toBeGreaterThan(0.9);
    expect(paydayScore(2026, 12, 9, "US")).toBeLessThan(0.1);
  });
  it("uses Thursday paydays in Australia", () => {
    expect(paydayScore(2026, 12, 10, "AU")).toBeGreaterThan(paydayScore(2026, 12, 8, "AU"));
  });
  it("uses the first week of the month in India", () => {
    expect(paydayScore(2026, 12, 2, "IN")).toBeGreaterThan(paydayScore(2026, 12, 18, "IN"));
  });
  it("picks the best day in the window", () => {
    const best = bestRetryTime(new Date("2026-12-12T15:00:00Z"), "America/New_York", "US", 4);
    expect(localParts(best.at, "America/New_York").d).toBe(15);
  });
});

describe("network advice", () => {
  it("blocks Visa stop-payment orders", () => {
    expect(interpretAdvice("visa", "R1").blocked).toBe(true);
  });
  it("flags Mastercard 01 as a new card", () => {
    expect(interpretAdvice("mastercard", "01")).toMatchObject({ blocked: true, needsNewCard: true });
  });
  it("ignores codes for other networks", () => {
    expect(interpretAdvice("amex", "03").blocked).toBe(false);
  });
});
