import { handle } from "@/lib/server/http";
import { resend } from "@/lib/mock/auth-store";

export async function POST(req: Request) {
  const { email } = (await req.json()) as { email: string };
  return handle(() => resend(email ?? ""));
}
