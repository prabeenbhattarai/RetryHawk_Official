import { handle } from "@/lib/server/http";
import { createSession, rateLimit, verifyEmail } from "@retryhawk/recovery";
import { clientIp, readJson } from "@/server/request";
import { setSessionCookies } from "@/server/session";

export async function POST(req: Request) {
  return handle(async () => {
    const { email, code } = await readJson<{ email?: string; code?: string }>(req, 2_000);
    // Each code also locks after 5 wrong tries; this stops cycling through new codes.
    await rateLimit(`verify:ip:${clientIp(req)}`, 30, 15 * 60);
    await rateLimit(`verify:email:${String(email ?? "").trim().toLowerCase()}`, 15, 60 * 60);
    const userId = await verifyEmail(String(email ?? ""), String(code ?? ""));
    const s = await createSession(userId, req.headers.get("user-agent"));
    await setSessionCookies(s.token, s.maxAgeSeconds);
    return { ok: true };
  });
}
