import { handle } from "@/lib/server/http";
import { rateLimit, signupWithPassword } from "@retryhawk/recovery";
import { clientIp, readJson } from "@/server/request";

export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson<{ email: string; password: string; name: string; company: string; website: string }>(req, 8_000);
    await rateLimit(`signup:ip:${clientIp(req)}`, 10, 60 * 60);
    await rateLimit(`signup:email:${String(body.email ?? "").trim().toLowerCase()}`, 5, 60 * 60);
    const r = await signupWithPassword({ email: String(body.email ?? ""), password: String(body.password ?? ""), name: String(body.name ?? ""), company: String(body.company ?? ""), website: String(body.website ?? "") });
    return { verify: true, email: r.email, devCode: r.devCode };
  });
}
