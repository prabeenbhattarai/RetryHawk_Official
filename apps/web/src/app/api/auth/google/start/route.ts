import { cookies } from "next/headers";
import { rateLimit } from "@retryhawk/recovery";
import { safeNext } from "@/lib/safe-next";
import { clientIp } from "@/server/request";
import { GOOGLE_COOKIE, googleConfigured, startGoogle } from "@/server/google";

// GET /api/auth/google/start?company=&website=&next=
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  if (!googleConfigured()) return Response.redirect(new URL("/login?error=" + encodeURIComponent("Google sign-in isn't set up yet."), req.url), 303);
  try {
    await rateLimit(`google:ip:${clientIp(req)}`, 30, 15 * 60);
  } catch (e) {
    return Response.redirect(new URL("/login?error=" + encodeURIComponent((e as Error).message), req.url), 303);
  }
  const g = startGoogle();
  const next = sp.get("next");
  (await cookies()).set(GOOGLE_COOKIE, JSON.stringify({ state: g.state, nonce: g.nonce, verifier: g.verifier, company: sp.get("company")?.slice(0, 80) ?? "", website: sp.get("website")?.slice(0, 120) ?? "", next: next ? safeNext(next, "") : "" }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: 600,
  });
  return Response.redirect(g.url, 303);
}
