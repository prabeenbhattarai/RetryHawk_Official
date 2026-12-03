import { handle } from "@/lib/server/http";
import { login } from "@/lib/mock/auth-store";

export async function POST(req: Request) {
  const { email, password } = (await req.json()) as { email: string; password: string };
  return handle(() => login(email ?? "", password ?? ""));
}
