import { handle } from "@/lib/server/http";
import { listWebhooks } from "@/lib/mock/store";
import { isLive, liveWebhooks } from "@/server/live";

export async function GET() {
  if (await isLive()) return handle(() => liveWebhooks());
  return handle(() => listWebhooks());
}
