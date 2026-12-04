import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { connectAuthorizeUrl, connectConfigured } from "@retryhawk/recovery";
import { STATE_COOKIE, finishConnect } from "@/server/stripe-popup";
import { currentSession } from "@/server/session";

// GET /api/stripe/connect/start[?popup=1]: send the signed-in owner to Stripe to
// log in, pick the account to connect (Stripe lists them all) and approve access.
export async function GET(req: Request) {
  const popup = new URL(req.url).searchParams.get("popup") === "1";
  const s = await currentSession();
  if (!s) return popup ? finishConnect(req, true, { ok: false, error: "Your session ended. Sign in again, then connect Stripe." }) : Response.redirect(new URL("/login?next=/dashboard", req.url), 303);
  if (!connectConfigured()) return finishConnect(req, popup, { ok: false, error: "Stripe Connect isn't set up on this server yet." });
  if (!["owner", "admin"].includes(s.user.role)) return finishConnect(req, popup, { ok: false, error: "Only owners and admins can connect Stripe." });

  const state = randomBytes(16).toString("base64url");
  // The state cookie also remembers whether this attempt runs in a popup.
  (await cookies()).set(STATE_COOKIE, `${state}${popup ? ".popup" : ""}`, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/stripe/connect", maxAge: 900 });
  return Response.redirect(connectAuthorizeUrl(state, { email: s.user.email, url: s.merchant.website ? `https://${s.merchant.website.replace(/^https?:\/\//, "")}` : undefined, businessName: s.merchant.name }), 303);
}
