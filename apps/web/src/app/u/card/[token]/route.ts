import { prisma } from "@retryhawk/db";
import { appUrl, customerDestination, isDryRunFor, verifyCardLink } from "@retryhawk/recovery";

// GET /u/card/<signed token>
// The link inside expiring-card reminders. Opens the Stripe Billing Portal at
// click time (portal sessions are short-lived, so they can't go in the email).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = verifyCardLink(token);
  if (!t) return page("This link isn't valid", "Please use the latest email from us, or contact support.", 404);

  const db = prisma();
  const merchant = await db.merchant.findUnique({ where: { id: t.merchantId } });
  const connection = await db.connection.findFirst({ where: { merchantId: t.merchantId, provider: "stripe", status: "active" }, orderBy: { connectedAt: "desc" } });
  if (!merchant || !connection) return page("This link has expired", "Please contact support for a new link.", 404);
  if (isDryRunFor(merchant)) return page("Dry run", `In live mode this opens the Stripe Billing Portal for customer ${t.customerId}.`);

  try {
    const url = await customerDestination(connection.externalAccountId, { customerId: t.customerId, needsAuth: false, returnUrl: `${appUrl()}/u/done` });
    if (url) return Response.redirect(url, 303);
  } catch (e) {
    console.error("[card link]", e);
  }
  return page("We couldn't open the payment page", `Please contact ${merchant.name} support.`, 502);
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
