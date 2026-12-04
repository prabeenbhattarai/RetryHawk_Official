import { cookies } from "next/headers";
import { GOOGLE_COOKIE, googleConfigured, startGoogle } from "@/server/google";

// GET /api/auth/google/start?company=&website=&next=
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  if (!googleConfigured()) return Response.redirect(new URL("/login?error=" + encodeURIComponent("Google sign-in isn't set up yet."), req.url), 303);
  const g = startGoogle();
  const next = sp.get("next");
  (await cookies()).set(GOOGLE_COOKIE, JSON.stringify({ state: g.state, nonce: g.nonce, verifier: g.verifier, company: sp.get("company")?.slice(0, 80) ?? "", website: sp.get("website")?.slice(0, 120) ?? "", next: next && next.startsWith("/") && !next.startsWith("//") ? next : "" }), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: 600,
  });
  return Response.redirect(g.url, 303);
}
