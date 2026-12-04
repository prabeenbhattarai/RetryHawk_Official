import { cookies } from "next/headers";
import { ConnectError, completeConnect } from "@retryhawk/recovery";
import { backfillFailedInvoices } from "@/server/backfill";
import { currentSession } from "@/server/session";

// Stripe returns here after the owner approves (or cancels) the connection.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const expected = jar.get("rh_stripe_state")?.value;
  jar.delete({ name: "rh_stripe_state", path: "/api/stripe/connect" });
  const back = (q: string) => Response.redirect(new URL(`/onboarding?${q}`, req.url), 303);

  if (url.searchParams.get("error")) return back(`stripe_error=${encodeURIComponent(url.searchParams.get("error_description") ?? "Connection cancelled")}`);
  const s = await currentSession();
  if (!s) return Response.redirect(new URL("/login?next=/onboarding", req.url), 303);
  if (!expected || url.searchParams.get("state") !== expected) return back(`stripe_error=${encodeURIComponent("Connection check failed. Please try again.")}`);
  const code = url.searchParams.get("code");
  if (!code) return back(`stripe_error=${encodeURIComponent("Stripe didn't return a code.")}`);

  try {
    const conn = await completeConnect(s.merchant.id, code);
    const imported = await backfillFailedInvoices(conn.externalAccountId).catch((e) => {
      console.error("[stripe backfill]", e);
      return { imported: 0, skipped: 0 };
    });
    return back(`stripe=connected&account=${conn.externalAccountId}&imported=${imported.imported}`);
  } catch (e) {
    console.error("[stripe connect]", e);
    return back(`stripe_error=${encodeURIComponent(e instanceof ConnectError ? e.message : "Stripe connection failed. Please try again.")}`);
  }
}
