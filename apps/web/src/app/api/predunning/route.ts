import { handle } from "@/lib/server/http";
import { listExpiring } from "@/lib/mock/store";
import { isLive } from "@/server/live";
import { liveExpiring } from "@/server/live-more";

export async function GET() {
  return handle(async () => ((await isLive()) ? liveExpiring() : listExpiring()));
}
