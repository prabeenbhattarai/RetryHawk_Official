import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { connectAuthorizeUrl, connectConfigured } from "@retryhawk/recovery";
import { currentSession } from "@/server/session";

// GET /api/stripe/connect/start: send the signed-in owner to Stripe to approve access.
export async function GET(req: Request) {
  const s = await currentSession();
  if (!s) return Response.redirect(new URL("/login?next=/onboarding", req.url), 303);
  if (!connectConfigured()) return Response.redirect(new URL("/onboarding?stripe_error=" + encodeURIComponent("Stripe Connect isn't set up yet (STRIPE_CONNECT_CLIENT_ID)."), req.url), 303);
  if (!["owner", "admin"].includes(s.user.role)) return Response.redirect(new URL("/dashboard?error=" + encodeURIComponent("Only owners and admins can connect Stripe."), req.url), 303);
  const state = randomBytes(16).toString("base64url");
  (await cookies()).set("rh_stripe_state", state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/stripe/connect", maxAge: 900 });
  return Response.redirect(connectAuthorizeUrl(state, { email: s.user.email, url: s.merchant.website ? `https://${s.merchant.website.replace(/^https?:\/\//, "")}` : undefined, businessName: s.merchant.name }), 303);
}
