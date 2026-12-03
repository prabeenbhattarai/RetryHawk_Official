import { handle } from "@/lib/server/http";
import { listExpiring } from "@/lib/mock/store";

export async function GET() {
  return handle(() => listExpiring());
}
