import { ingestStripeEvent } from "@/server/ingest-stripe";
import { verifyStripeEvent, WebhookConfigError, WebhookSignatureError } from "@/server/stripe";

// POST /api/webhooks/stripe
// Point Stripe (or `stripe listen --forward-to localhost:3000/api/webhooks/stripe`) here.
// The raw body is needed for signature verification, so read it as text.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const raw = await req.text();
  let event;
  try {
    event = verifyStripeEvent(raw, req.headers.get("stripe-signature"));
  } catch (e) {
    if (e instanceof WebhookConfigError) return Response.json({ error: e.message }, { status: 500 });
    if (e instanceof WebhookSignatureError) return Response.json({ error: `Signature check failed: ${e.message}` }, { status: 400 });
    throw e;
  }
  try {
    const result = await ingestStripeEvent(event);
    return Response.json({ received: true, ...result });
  } catch (e) {
    console.error("[stripe webhook]", event.id, e);
    return Response.json({ received: false, error: "Processing failed; Stripe will retry" }, { status: 500 });
  }
}
