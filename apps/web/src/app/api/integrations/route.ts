import { handle } from "@/lib/server/http";
import { listIntegrations } from "@/lib/mock/store";

export async function GET() {
  return handle(() => listIntegrations());
}
