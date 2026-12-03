import "server-only";
import Stripe from "stripe";

// Stripe access for the API routes. Keys come from apps/web/.env.local
// locally and from the host's environment in production.

let client: Stripe | null = null;

/** Stripe API client, or null when no secret key is configured (webhook-only mode). */
export function stripeClient(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  if (key.startsWith("sk_live_") && process.env.RETRYHAWK_ALLOW_LIVE !== "true") {
    throw new Error("Refusing to use a live Stripe key. Use a test key (sk_test_...) or set RETRYHAWK_ALLOW_LIVE=true deliberately.");
  }
  client ??= new Stripe(key);
  return client;
}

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
