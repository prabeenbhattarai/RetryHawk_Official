import { handle } from "@/lib/server/http";
import { getSettings, updateSettings } from "@/lib/mock/store";
import type { Settings } from "@/lib/types";
import { isLive } from "@/server/live";
import { liveSettings, liveUpdateSettings } from "@/server/live-config";

export async function GET() {
  if (await isLive()) return handle(() => liveSettings());
  return handle(() => getSettings());
}
export async function PATCH(req: Request) {
  const patch = (await req.json()) as Partial<Settings>;
  if (await isLive()) return handle(() => liveUpdateSettings(patch));
  return handle(() => updateSettings(patch));
}
