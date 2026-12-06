import type Stripe from "stripe";
import { isDryRun, stripe, stripeAccountOpts } from "./env";

// Everything RetryHawk changes in Stripe goes through here, so it's easy to
// audit. In dry-run mode nothing is sent to Stripe.

export type PayResult =
  | { ok: true; alreadyPaid?: boolean; dryRun?: false }
  | { ok: false; declineCode: string; networkAdvice: string | null; message: string; dryRun?: boolean };

/** Retry the invoice's payment. The idempotency key makes a repeated call safe. */
export async function payInvoice(accountId: string, invoiceId: string, idempotencyKey: string, opts: { dryRun?: boolean } = {}): Promise<PayResult> {
  if (isDryRun() || opts.dryRun) return { ok: false, dryRun: true, declineCode: "dry_run", networkAdvice: null, message: "Dry run: no charge attempted" };
  const s = stripe()!;
  try {
    await s.invoices.pay(invoiceId, {}, { idempotencyKey, ...stripeAccountOpts(accountId) });
    return { ok: true };
  } catch (e) {
    const err = e as Stripe.errors.StripeError & { decline_code?: string; raw?: { network_advice_code?: string } };
    if (err.code === "invoice_already_paid" || /already paid/i.test(err.message ?? "")) return { ok: true, alreadyPaid: true };
    return {
      ok: false,
      declineCode: err.decline_code ?? err.code ?? "processing_error",
      networkAdvice: err.raw?.network_advice_code ?? null,
      message: err.message ?? "Charge failed",
    };
  }
}

/** Apply the merchant's end action once recovery is over. */
export async function applyEndAction(accountId: string, action: "cancel" | "pause" | "unpaid", ids: { invoiceId: string; subscriptionId: string | null }, mode: { dryRun?: boolean } = {}): Promise<string> {
  if (isDryRun() || mode.dryRun) return `Dry run: would ${action === "cancel" ? "cancel the subscription" : action === "pause" ? "pause collection" : "mark the invoice uncollectible"}`;
  const s = stripe()!;
  const opts = stripeAccountOpts(accountId);
  if (action === "unpaid" || !ids.subscriptionId) {
    await s.invoices.markUncollectible(ids.invoiceId, {}, opts);
    return "Invoice marked uncollectible in Stripe";
  }
  if (action === "pause") {
    await s.subscriptions.update(ids.subscriptionId, { pause_collection: { behavior: "void" } }, opts);
    return "Subscription collection paused in Stripe";
  }
  await s.subscriptions.cancel(ids.subscriptionId, {}, opts);
  return "Subscription cancelled in Stripe";
}

/**
 * Where the customer lands from a reminder: the invoice's hosted page for
 * 3D Secure, otherwise the Billing Portal to change their card.
 */
export async function customerDestination(accountId: string, opts: { invoiceId?: string; customerId: string; needsAuth: boolean; returnUrl: string; dryRun?: boolean }): Promise<string | null> {
  if (isDryRun() || opts.dryRun) return null;
  const s = stripe()!;
  const req = stripeAccountOpts(accountId);
  if (opts.needsAuth && opts.invoiceId) {
    const inv = await s.invoices.retrieve(opts.invoiceId, {}, req);
    if (inv.hosted_invoice_url) return inv.hosted_invoice_url;
  }
  const session = await s.billingPortal.sessions.create({ customer: opts.customerId, return_url: opts.returnUrl, flow_data: { type: "payment_method_update" } }, req);
  return session.url;
}
