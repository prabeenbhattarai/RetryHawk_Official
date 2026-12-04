import { handle, type Ctx } from "@/lib/server/http";
import { toggleIntegration } from "@/lib/mock/store";
import { isLive } from "@/server/live";
import { liveIntegrationToggle } from "@/server/live-more";

export async function POST(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const { connect } = (await req.json()) as { connect: boolean };
  return handle(async () => ((await isLive()) ? liveIntegrationToggle(id, connect) : toggleIntegration(id, connect)));
}
