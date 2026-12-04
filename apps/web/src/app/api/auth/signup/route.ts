import { handle } from "@/lib/server/http";
import { signupWithPassword } from "@retryhawk/recovery";

export async function POST(req: Request) {
  const body = (await req.json()) as { email: string; password: string; name: string; company: string; website: string };
  return handle(async () => {
    const r = await signupWithPassword(body);
    return { verify: true, email: r.email, devCode: r.devCode };
  });
}
