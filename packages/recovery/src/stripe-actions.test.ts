import { afterEach, describe, expect, it, vi } from "vitest";
import { applyEndAction, payInvoice } from "./stripe-actions";

afterEach(() => vi.unstubAllEnvs());

describe("practice mode never touches Stripe", () => {
  it("doesn't charge or change subscriptions for a company in practice mode, even with the server live", async () => {
    vi.stubEnv("RETRYHAWK_DRY_RUN", "false");
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_not_called");
    const pay = await payInvoice("acct_x", "in_x", "key_1", { dryRun: true });
    expect(pay).toMatchObject({ ok: false, dryRun: true });
    expect(await applyEndAction("acct_x", "cancel", { invoiceId: "in_x", subscriptionId: "sub_x" }, { dryRun: true })).toMatch(/^Dry run/);
  });
});
