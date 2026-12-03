import "server-only";
import Stripe from "stripe";

// Webhook signature verification. Stripe API calls live in @retryhawk/recovery.

/** Verify the Stripe-Signature header against the raw request body. Throws if invalid. */
export function verifyStripeEvent(rawBody: string, signature: string | null): Stripe.Event {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new WebhookConfigError("STRIPE_WEBHOOK_SECRET is not set");
  if (!signature) throw new WebhookSignatureError("Missing Stripe-Signature header");
  try {
    return Stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch (e) {
    throw new WebhookSignatureError(e instanceof Error ? e.message : "Invalid signature");
  }
}

export class WebhookSignatureError extends Error {}
export class WebhookConfigError extends Error {}
