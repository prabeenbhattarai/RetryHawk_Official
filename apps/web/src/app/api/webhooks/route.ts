import { handle } from "@/lib/server/http";
import { listWebhooks } from "@/lib/mock/store";

export async function GET() {
  return handle(() => listWebhooks());
}
