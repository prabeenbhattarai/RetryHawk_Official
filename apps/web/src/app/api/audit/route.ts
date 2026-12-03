import { handle } from "@/lib/server/http";
import { listAudit } from "@/lib/mock/store";

export async function GET() {
  return handle(() => listAudit());
}
