import { handle } from "@/lib/server/http";
import { createSession, verifyEmail } from "@retryhawk/recovery";
import { setSessionCookies } from "@/server/session";

export async function POST(req: Request) {
  const { email, code } = (await req.json()) as { email: string; code: string };
  return handle(async () => {
    const userId = await verifyEmail(email ?? "", code ?? "");
    const s = await createSession(userId, req.headers.get("user-agent"));
    await setSessionCookies(s.token, s.maxAgeSeconds);
    return { ok: true };
  });
}
