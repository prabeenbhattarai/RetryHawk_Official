import { handle } from "@/lib/server/http";
import { readJson } from "@/server/request";
import { recoveryMode, setRecoveryMode } from "@/server/recovery-mode";

// GET: practice mode or live recovery for the signed-in company.
// POST { live: boolean }: owner starts or pauses recovery.
export async function GET() {
  return handle(() => recoveryMode());
}

export async function POST(req: Request) {
  return handle(async () => {
    const { live } = await readJson<{ live?: unknown }>(req, 200);
    if (typeof live !== "boolean") throw new Error("Say whether recovery should be live.");
    return setRecoveryMode(live);
  });
}
