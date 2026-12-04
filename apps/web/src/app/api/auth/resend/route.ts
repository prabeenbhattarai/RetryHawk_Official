import { handle } from "@/lib/server/http";
import { resendCode } from "@retryhawk/recovery";

export async function POST(req: Request) {
  const { email } = (await req.json()) as { email: string };
  return handle(() => resendCode(email ?? ""));
}
