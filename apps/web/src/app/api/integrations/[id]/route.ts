import { handle, type Ctx } from "@/lib/server/http";
import { toggleIntegration } from "@/lib/mock/store";

export async function POST(req: Request, { params }: Ctx<"id">) {
  const { id } = await params;
  const { connect } = (await req.json()) as { connect: boolean };
  return handle(() => toggleIntegration(id, connect));
}
