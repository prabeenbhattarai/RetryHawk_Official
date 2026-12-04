import { handle } from "@/lib/server/http";
import { listAudit } from "@/lib/mock/store";
import { isLive } from "@/server/live";
import { liveAudit } from "@/server/live-config";

export async function GET() {
  if (await isLive()) return handle(() => liveAudit());
  return handle(() => listAudit());
}
