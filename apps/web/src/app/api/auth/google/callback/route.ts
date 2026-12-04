import { cookies } from "next/headers";
import { AuthError, createSession, loginWithGoogle } from "@retryhawk/recovery";
import { GOOGLE_COOKIE, finishGoogle } from "@/server/google";
import { setSessionCookies } from "@/server/session";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const raw = jar.get(GOOGLE_COOKIE)?.value;
  jar.delete({ name: GOOGLE_COOKIE, path: "/api/auth/google" });
  const fail = (msg: string, reason?: string) => Response.redirect(new URL(`/login?error=${encodeURIComponent(msg)}${reason ? `&reason=${reason}` : ""}`, req.url), 303);

  if (url.searchParams.get("error")) return fail("Google sign-in was cancelled.");
  if (!raw) return fail("Your sign-in took too long. Please try again.");
  const saved = JSON.parse(raw) as { state: string; nonce: string; verifier: string; company: string; website: string; next: string };
  if (url.searchParams.get("state") !== saved.state) return fail("Sign-in check failed. Please try again.");
  const code = url.searchParams.get("code");
  if (!code) return fail("Google didn't return a sign-in code.");

  try {
    const profile = await finishGoogle(code, saved.verifier, saved.nonce);
    const r = await loginWithGoogle(profile, { name: saved.company, website: saved.website });
    const s = await createSession(r.userId, req.headers.get("user-agent"));
    await setSessionCookies(s.token, s.maxAgeSeconds);
    return Response.redirect(new URL(r.created && !r.joinedExisting ? "/onboarding" : saved.next || "/dashboard", req.url), 303);
  } catch (e) {
    if (e instanceof AuthError) return fail(e.message, e.reason);
    console.error("[google sign-in]", e);
    return fail("Google sign-in failed. Please try again.");
  }
}
