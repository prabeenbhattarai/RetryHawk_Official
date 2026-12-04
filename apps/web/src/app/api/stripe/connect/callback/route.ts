import { cookies } from "next/headers";
import { ConnectError, completeConnect } from "@retryhawk/recovery";
import { backfillFailedInvoices } from "@/server/backfill";
import { STATE_COOKIE, finishConnect } from "@/server/stripe-popup";
import { currentSession } from "@/server/session";

// Stripe returns here after the owner approves (or cancels) the connection.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const saved = jar.get(STATE_COOKIE)?.value ?? "";
  jar.delete({ name: STATE_COOKIE, path: "/api/stripe/connect" });
  const popup = saved.endsWith(".popup");
  const expected = saved.replace(/\.popup$/, "");
  const fail = (error: string) => finishConnect(req, popup, { ok: false, error });

  if (url.searchParams.get("error")) return fail(url.searchParams.get("error") === "access_denied" ? "You cancelled the connection on Stripe." : (url.searchParams.get("error_description") ?? "Connection cancelled."));
  const s = await currentSession();
  if (!s) return popup ? fail("Your session ended. Sign in again, then connect Stripe.") : Response.redirect(new URL("/login?next=/dashboard", req.url), 303);
  if (!expected || url.searchParams.get("state") !== expected) return fail("Connection check failed. Please try again.");
  const code = url.searchParams.get("code");
  if (!code) return fail("Stripe didn't return a code.");

  try {
    const conn = await completeConnect(s.merchant.id, code);
    const imported = await backfillFailedInvoices(conn.externalAccountId).catch((e) => {
      console.error("[stripe backfill]", e);
      return { imported: 0, skipped: 0 };
    });
    return finishConnect(req, popup, { ok: true, account: conn.externalAccountId, imported: imported.imported });
  } catch (e) {
    console.error("[stripe connect]", e);
    return fail(e instanceof ConnectError ? e.message : "Stripe connection failed. Please try again.");
  }
}
