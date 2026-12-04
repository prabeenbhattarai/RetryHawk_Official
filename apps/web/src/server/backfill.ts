import "server-only";
import type Stripe from "stripe";
import { stripe, stripeAccountOpts } from "@retryhawk/recovery";
import { ingestStripeEvent } from "./ingest-stripe";

// After a merchant connects Stripe, import invoices that already failed in
// the last 90 days so recovery starts straight away. Each one goes through
// the normal ingest pipeline, so re-running the import never duplicates.

const MAX_INVOICES = 500;

export async function backfillFailedInvoices(accountId: string, days = 90) {
  const s = stripe();
  if (!s) return { imported: 0, skipped: 0, note: "STRIPE_SECRET_KEY not set" };
  const since = Math.floor(Date.now() / 1000) - days * 86_400;
  let imported = 0;
  let skipped = 0;
  let seen = 0;
  for await (const inv of s.invoices.list({ status: "open", created: { gte: since }, collection_method: "charge_automatically", limit: 100 }, stripeAccountOpts(accountId))) {
    if (++seen > MAX_INVOICES) break;
    if (!inv.id || (inv.attempt_count ?? 0) < 1 || inv.amount_due <= 0) {
      skipped++;
      continue;
    }
    const event = {
      id: `evt_backfill_${inv.id}`,
      object: "event",
      type: "invoice.payment_failed",
      created: inv.status_transitions?.finalized_at ?? inv.created,
      livemode: inv.livemode,
      account: accountId === "self" ? undefined : accountId,
      data: { object: inv },
    } as unknown as Stripe.Event;
    const r = await ingestStripeEvent(event);
    if (r.status === "processed") imported++;
    else skipped++;
  }
  return { imported, skipped };
}
