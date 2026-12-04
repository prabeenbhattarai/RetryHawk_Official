import { handle } from "@/lib/server/http";
import { createSession, loginWithPassword } from "@retryhawk/recovery";
import { setSessionCookies } from "@/server/session";

export async function POST(req: Request) {
  const { email, password } = (await req.json()) as { email: string; password: string };
  return handle(async () => {
    const userId = await loginWithPassword(email ?? "", password ?? "");
    const s = await createSession(userId, req.headers.get("user-agent"));
    await setSessionCookies(s.token, s.maxAgeSeconds);
    return { ok: true };
  });
}
