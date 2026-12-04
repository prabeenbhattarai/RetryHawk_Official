import { handle } from "@/lib/server/http";
import { listIntegrations } from "@/lib/mock/store";
import { isLive } from "@/server/live";
import { liveIntegrations } from "@/server/live-more";

export async function GET() {
  return handle(async () => ((await isLive()) ? liveIntegrations() : listIntegrations()));
}
