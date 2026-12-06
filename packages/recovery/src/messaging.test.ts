import { afterEach, describe, expect, it, vi } from "vitest";
import { sendMessage } from "./messaging";

// vitest.config sets RETRYHAWK_DRY_RUN=true.
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("dry run and messages", () => {
  it("never delivers a customer message in dry run, even with an email provider set", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const r = await sendMessage({ channel: "email", to: "customer@example.com", subject: "Your payment failed", text: "hi", fromName: "Acme", toCustomer: true });
    expect(r.transport).toBe("dry-run");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("still sends account emails like sign-up codes", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "em_1" }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const r = await sendMessage({ channel: "email", to: "owner@acme.io", subject: "123456 is your code", text: "code", fromName: "RetryHawk" });
    expect(r.transport).toBe("resend");
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("delivers customer messages once dry run is off", async () => {
    vi.stubEnv("RETRYHAWK_DRY_RUN", "false");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "em_2" }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const r = await sendMessage({ channel: "email", to: "customer@example.com", text: "hi", fromName: "Acme", toCustomer: true });
    expect(r.transport).toBe("resend");
  });

  it("a company still in practice mode never contacts customers, even with the server live", async () => {
    vi.stubEnv("RETRYHAWK_DRY_RUN", "false");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_x");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const r = await sendMessage({ channel: "email", to: "customer@example.com", text: "hi", fromName: "Acme", toCustomer: true, dryRun: true });
    expect(r.transport).toBe("dry-run");
    expect(fetch).not.toHaveBeenCalled();
  });
});
