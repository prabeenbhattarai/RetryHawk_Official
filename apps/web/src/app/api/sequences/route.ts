import { handle } from "@/lib/server/http";
import { createSequence, listSequences } from "@/lib/mock/store";
import { isLive } from "@/server/live";
import { liveCreateSequence, liveSequences } from "@/server/live-config";

export async function GET() {
  if (await isLive()) return handle(() => liveSequences());
  return handle(() => listSequences());
}
export async function POST(req: Request) {
  const { name } = (await req.json()) as { name: string };
  if (await isLive()) return handle(() => liveCreateSequence(name));
  return handle(() => createSequence(name || "Untitled sequence"));
}
