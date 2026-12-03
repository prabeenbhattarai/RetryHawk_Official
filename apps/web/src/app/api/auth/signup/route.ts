import { handle } from "@/lib/server/http";
import { signup } from "@/lib/mock/auth-store";

export async function POST(req: Request) {
  const body = await req.json();
  return handle(() => signup(body));
}
