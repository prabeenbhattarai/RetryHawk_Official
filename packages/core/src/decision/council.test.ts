import { describe, expect, it } from "vitest";
import { decide } from "./decide";
import { DEFAULT_POLICY, type DecisionContext } from "./types";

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
const said = (d: ReturnType<typeof decide>, from: string, kind?: string) => d.transcript!.filter((m) => m.from === from && (!kind || m.kind === kind));

describe("the council", () => {
  it("opens with the question and closes with the Chair's decision", () => {
    const d = decide(ctx());
    expect(d.transcript![0].from).toBe("Chair");
    const last = d.transcript![d.transcript!.length - 1];
    expect(last).toMatchObject({ from: "Chair", kind: "decision" });
    expect(last.text).toContain(d.summary);
  });

  it("lets the Analyst's retry stand when the rules allow it", () => {
    const d = decide(ctx());
    expect(said(d, "Analyst", "proposal")).toHaveLength(1);
    expect(said(d, "Guardian", "veto")).toHaveLength(0);
    expect(d.decidedBy).toBe("Analyst");
  });

  it("has the Guardian veto a retry on a stolen card and hand off to the Messenger", () => {
    const d = decide(ctx({ invoice: { declineCode: "stolen_card" } }));
    const veto = said(d, "Guardian", "veto")[0];
    expect(veto.to).toBe("Analyst");
    expect(said(d, "Guardian", "handoff")[0].to).toBe("Messenger");
    expect(d.decidedBy).toBe("Messenger");
    expect(d.action).toBe("card_update_link");
  });

  it("has the Messenger refuse a hand-off for a do-not-contact customer", () => {
    const d = decide(ctx({ invoice: { declineCode: "expired_card" }, customer: { doNotContact: true } }));
    expect(said(d, "Messenger", "veto")).toHaveLength(1);
    expect(d.action).toBe("hold");
  });

  it("stops at the Ledger when the invoice is paid, before anyone else speaks", () => {
    const d = decide(ctx({ invoice: { status: "paid" } }));
    expect(said(d, "Ledger", "veto")).toHaveLength(1);
    expect(said(d, "Analyst")).toHaveLength(0);
    expect(d.decidedBy).toBe("Ledger");
  });

  it("lets the Timekeeper reschedule a night-time retry", () => {
    const night = new Date("2026-12-15T07:00:00Z");
    const d = decide({ ...ctx({ step: { runAt: night } }), now: night });
    expect(said(d, "Timekeeper", "proposal").length).toBeGreaterThan(0);
    expect(d.decidedBy).toBe("Timekeeper");
  });

  it("sends the Risk officer's concerns to the owner", () => {
    const d = decide(ctx({ invoice: { amountUsd: 900, amount: 90000 }, merchant: { providerRetriesEnabled: true } }));
    const requests = d.transcript!.filter((m) => m.kind === "request");
    expect(requests.length).toBe(2);
    expect(requests.every((m) => m.to === "owner")).toBe(true);
    expect(d.transcript!.at(-1)!.to).toBe("owner");
  });

  it("tags every check and risk factor with the agent that produced it", () => {
    const d = decide(ctx({ customer: { priorFailures12m: 4 }, history: { retriesLast30d: 6 } }));
    expect(d.checks.every((c) => !!c.agent)).toBe(true);
    expect(d.risk.factors.every((f) => !!f.agent)).toBe(true);
  });

  it("notes when the owner acted directly", () => {
    const d = decide(ctx({ step: { source: "manual" }, invoice: { amountUsd: 5000, amount: 500000 } }));
    expect(d.transcript!.some((m) => m.from === "Chair" && /owner asked for this directly/.test(m.text))).toBe(true);
  });

  it("never uses em dashes in what agents say", () => {
    for (const code of ["insufficient_funds", "stolen_card", "authentication_required", "weird_code"]) {
      const d = decide(ctx({ invoice: { declineCode: code } }));
      for (const m of d.transcript!) expect(m.text).not.toMatch(/—/);
    }
  });
});
