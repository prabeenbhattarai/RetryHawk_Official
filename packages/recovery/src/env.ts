import Stripe from "stripe";

// Runtime configuration shared by the web app, the cron route and the worker.

export function appUrl() {
  const url = process.env.RETRYHAWK_APP_URL?.trim();
  if (url) return url.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

/**
 * Dry run: decisions, reviews, timelines and messages all work, but no charge
 * is attempted and nothing is changed in Stripe. On by default until a Stripe
 * test key is configured, so local testing can never touch money by accident.
 */
export function isDryRun() {
  return process.env.RETRYHAWK_DRY_RUN === "true" || !process.env.STRIPE_SECRET_KEY;
}

let client: Stripe | null = null;

export function stripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  if (key.startsWith("sk_live_") && process.env.RETRYHAWK_ALLOW_LIVE !== "true") {
    throw new Error("Refusing to use a live Stripe key. Use a test key (sk_test_...) or set RETRYHAWK_ALLOW_LIVE=true deliberately.");
  }
  client ??= new Stripe(key);
  return client;
}

/** Request options for a connected account. Direct ("self") connections use the platform key as is. */
export function stripeAccountOpts(externalAccountId: string): Stripe.RequestOptions {
  return externalAccountId && externalAccountId !== "self" ? { stripeAccount: externalAccountId } : {};
}
