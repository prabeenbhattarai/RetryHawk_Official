import { prisma } from "@retryhawk/db";
import { appUrl, customerDestination, isDryRunFor, verifyPaymentLink } from "@retryhawk/recovery";

// GET /u/<signed token>?m=<message id>
// The link inside every reminder. Records the click, then sends the customer
// to the billing provider's hosted page (Billing Portal, or the invoice page
// when the bank needs 3D Secure). Card details never touch RetryHawk.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = verifyPaymentLink(token);
  if (!id) return page("This link isn't valid", "Please use the latest email from us, or contact support.", 404);

  const db = prisma();
  const p = await db.failedPayment.findUnique({ where: { id }, include: { customer: true, merchant: true } });
  if (!p) return page("This link has expired", "Please contact support for a new link.", 404);
  if (p.status === "recovered") return page("You're all set", "This payment has already been made. Thank you!");

  const messageId = new URL(req.url).searchParams.get("m");
  if (messageId) await db.message.updateMany({ where: { id: messageId, failedPaymentId: p.id, clickedAt: null }, data: { clickedAt: new Date() } });
  await db.paymentEvent.create({ data: { failedPaymentId: p.id, type: "clicked", title: "Customer opened the update link", result: "info", actor: "Customer" } });

  // The payment's own billing account, only while it's connected.
  const connection = await db.connection.findFirst({ where: { merchantId: p.merchantId, provider: p.provider, externalAccountId: p.accountId, status: "active" } });
  if (!connection) return page("This link has expired", "Please contact support for a new link.", 404);
  const customer = p.customer.externalId;
  if (isDryRunFor(p.merchant)) {
    return page("Dry run", `In live mode this opens the Stripe ${p.declineCategory === "AUTH_REQUIRED" ? "invoice page to confirm the payment" : "Billing Portal to update the card"} for customer ${customer}. Add STRIPE_SECRET_KEY to turn it on.`);
  }
  try {
    const url = await customerDestination(connection.externalAccountId, {
      invoiceId: p.externalInvoiceId,
      customerId: customer,
      needsAuth: p.declineCategory === "AUTH_REQUIRED",
      returnUrl: `${appUrl()}/u/done`,
    });
    if (url) return Response.redirect(url, 303);
  } catch (e) {
    console.error("[update link]", e);
  }
  return page("We couldn't open the payment page", `Please contact ${p.merchant.name.replace(/ \(dev\)$/, "")} support.`, 502);
}

function page(title: string, body: string, status = 200) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return new Response(
    `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<body style="font-family:system-ui,sans-serif;background:#f5f4ef;color:#13150f;display:grid;place-items:center;min-height:100vh;margin:0">
<main style="background:#fff;border:1px solid #e4e2d9;border-radius:20px;padding:32px;max-width:420px;margin:16px">
<h1 style="font-size:22px;margin:0 0 8px">${esc(title)}</h1><p style="color:#6b6f64;line-height:1.6;margin:0">${esc(body)}</p></main></body>`,
    { status, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}
