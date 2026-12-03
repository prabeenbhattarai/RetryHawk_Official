import { handle } from "@/lib/server/http";
import { createSequence, listSequences } from "@/lib/mock/store";

export async function GET() {
  return handle(() => listSequences());
}
export async function POST(req: Request) {
  const { name } = (await req.json()) as { name: string };
  return handle(() => createSequence(name || "Untitled sequence"));
}
