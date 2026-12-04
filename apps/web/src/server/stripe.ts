import "server-only";
import Stripe from "stripe";

// Webhook signature verification. Stripe API calls live in @retryhawk/recovery.

/** Verify the Stripe-Signature header against the raw request body. Throws if invalid. */
export function verifyStripeEvent(rawBody: string, signature: string | null): Stripe.Event {
  // The platform endpoint and the Connect endpoint (events from connected
  // accounts) each have their own signing secret. Either may sign the event.
  const secrets = [process.env.STRIPE_WEBHOOK_SECRET, process.env.STRIPE_CONNECT_WEBHOOK_SECRET].filter(Boolean) as string[];
  if (!secrets.length) throw new WebhookConfigError("STRIPE_WEBHOOK_SECRET is not set");
  if (!signature) throw new WebhookSignatureError("Missing Stripe-Signature header");
  let last: unknown;
  for (const secret of secrets) {
    try {
      return Stripe.webhooks.constructEvent(rawBody, signature, secret);
    } catch (e) {
      last = e;
    }
  }
  throw new WebhookSignatureError(last instanceof Error ? last.message : "Invalid signature");
}

export class WebhookSignatureError extends Error {}
export class WebhookConfigError extends Error {}
