import { handle } from "@/lib/server/http";
import { createSession, loginWithPassword, rateLimit } from "@retryhawk/recovery";
import { clientIp, readJson } from "@/server/request";
import { setSessionCookies } from "@/server/session";

export async function POST(req: Request) {
  return handle(async () => {
    const { email, password } = await readJson<{ email?: string; password?: string }>(req, 4_000);
    // Per IP (spraying many accounts) and per email (guessing one), on top of the account lockout.
    await rateLimit(`login:ip:${clientIp(req)}`, 30, 15 * 60);
    await rateLimit(`login:email:${String(email ?? "").trim().toLowerCase()}`, 10, 15 * 60);
    const userId = await loginWithPassword(String(email ?? ""), String(password ?? ""));
    const s = await createSession(userId, req.headers.get("user-agent"));
    await setSessionCookies(s.token, s.maxAgeSeconds);
    return { ok: true };
  });
}
