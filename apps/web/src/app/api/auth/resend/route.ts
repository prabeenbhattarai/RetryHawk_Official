import { handle } from "@/lib/server/http";
import { rateLimit, resendCode } from "@retryhawk/recovery";
import { clientIp, readJson } from "@/server/request";

export async function POST(req: Request) {
  return handle(async () => {
    const { email } = await readJson<{ email?: string }>(req, 1_000);
    const e = String(email ?? "").trim().toLowerCase();
    // Emails cost money and can be used to annoy someone: one per 30s, five per hour.
    await rateLimit(`resend:gap:${e}`, 1, 30);
    await rateLimit(`resend:email:${e}`, 5, 60 * 60);
    await rateLimit(`resend:ip:${clientIp(req)}`, 20, 60 * 60);
    return resendCode(e);
  });
}
