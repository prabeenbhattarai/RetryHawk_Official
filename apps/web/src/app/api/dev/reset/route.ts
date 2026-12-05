import { handle } from "@/lib/server/http";
import { resetDb } from "@/lib/mock/store";

// Resets the in-memory demo data. Local development only.
export async function POST() {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  return handle(() => {
    resetDb();
    return { ok: true };
  });
}
