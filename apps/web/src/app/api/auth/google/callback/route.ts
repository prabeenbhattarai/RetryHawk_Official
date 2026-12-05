import { cookies } from "next/headers";
import { AuthError, createSession, loginWithGoogle } from "@retryhawk/recovery";
import { GOOGLE_COOKIE, finishGoogle } from "@/server/google";
import { setSessionCookies } from "@/server/session";
import { safeNext } from "@/lib/safe-next";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const raw = jar.get(GOOGLE_COOKIE)?.value;
  jar.delete({ name: GOOGLE_COOKIE, path: "/api/auth/google" });
  const fail = (msg: string, reason?: string) => Response.redirect(new URL(`/login?error=${encodeURIComponent(msg)}${reason ? `&reason=${reason}` : ""}`, req.url), 303);

  if (url.searchParams.get("error")) return fail("Google sign-in was cancelled.");
  if (!raw) return fail("Your sign-in took too long. Please try again.");
  let saved: { state: string; nonce: string; verifier: string; company: string; website: string; next: string };
  try {
    saved = JSON.parse(raw);
  } catch {
    return fail("Sign-in check failed. Please try again.");
  }
  if (url.searchParams.get("state") !== saved.state) return fail("Sign-in check failed. Please try again.");
  const code = url.searchParams.get("code");
  if (!code) return fail("Google didn't return a sign-in code.");

  // Each step reports where it failed, so production errors can be told apart without the logs.
  let step = "token";
  try {
    const profile = await finishGoogle(code, saved.verifier, saved.nonce);
    step = "account";
    const r = await loginWithGoogle(profile, { name: saved.company, website: saved.website });
    step = "session";
    const s = await createSession(r.userId, req.headers.get("user-agent"));
    await setSessionCookies(s.token, s.maxAgeSeconds);
    return Response.redirect(new URL(safeNext(saved.next), req.url), 303);
  } catch (e) {
    if (e instanceof AuthError) return fail(e.message, e.reason);
    console.error(`[google sign-in] failed at ${step}:`, e);
    const detail = step === "token" && e instanceof Error ? ` (${e.message.slice(0, 120)})` : "";
    const where = step === "token" ? "Google didn't accept the sign-in" : "We couldn't save your account (database)";
    return fail(`${where}${detail}. Please try again. Ref: ${step}`);
  }
}
