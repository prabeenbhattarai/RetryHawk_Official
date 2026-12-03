import { handle } from "@/lib/server/http";
import { verify } from "@/lib/mock/auth-store";

export async function POST(req: Request) {
  const { email, code } = (await req.json()) as { email: string; code: string };
  return handle(() => verify(email ?? "", code ?? ""));
}
