import { handle } from "@/lib/server/http";
import { getReports } from "@/lib/mock/store";

export async function GET() {
  return handle(() => getReports());
}
