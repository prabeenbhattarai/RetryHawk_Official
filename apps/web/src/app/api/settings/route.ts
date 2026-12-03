import { handle } from "@/lib/server/http";
import { getSettings, updateSettings } from "@/lib/mock/store";
import type { Settings } from "@/lib/types";

export async function GET() {
  return handle(() => getSettings());
}
export async function PATCH(req: Request) {
  const patch = (await req.json()) as Partial<Settings>;
  return handle(() => updateSettings(patch));
}
