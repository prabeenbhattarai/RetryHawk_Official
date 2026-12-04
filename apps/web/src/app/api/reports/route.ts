import { handle } from "@/lib/server/http";
import { getReports } from "@/lib/mock/store";
import { isLive } from "@/server/live";
import { liveReports } from "@/server/live-more";

export async function GET() {
  return handle(async () => ((await isLive()) ? liveReports() : getReports()));
}
