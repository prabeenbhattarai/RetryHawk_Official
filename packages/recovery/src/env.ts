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
/** Reads an on/off setting forgivingly: true, "true", True, 1, yes, with stray spaces or quotes. */
export function envFlag(name: string) {
  const v = (process.env[name] ?? "").trim().replace(/^["']|["']$/g, "").trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes" || v === "on";
}

export function isDryRun() {
  return envFlag("RETRYHAWK_DRY_RUN") || !process.env.STRIPE_SECRET_KEY?.trim();
}

/** Dry run for one company: the server-wide setting, or the company's own practice mode. */
export function isDryRunFor(m?: { dryRun?: boolean } | null) {
  return isDryRun() || !!m?.dryRun;
}

let client: Stripe | null = null;

export function stripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim().replace(/^["']|["']$/g, "");
  if (!key) return null;
  if (key.startsWith("sk_live_") && !envFlag("RETRYHAWK_ALLOW_LIVE")) {
    const raw = process.env.RETRYHAWK_ALLOW_LIVE;
    const seen = raw === undefined ? "it isn't set on this deployment" : `it is set to ${JSON.stringify(raw)}`;
    throw new Error(`Refusing to use a live Stripe key: RETRYHAWK_ALLOW_LIVE must be true, but ${seen}. Set it for Production in Vercel and redeploy.`);
  }
  client ??= new Stripe(key);
  return client;
}

/** Request options for a connected account. Direct ("self") connections use the platform key as is. */
export function stripeAccountOpts(externalAccountId: string): Stripe.RequestOptions {
  return externalAccountId && externalAccountId !== "self" ? { stripeAccount: externalAccountId } : {};
}
