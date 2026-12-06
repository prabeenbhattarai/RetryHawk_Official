import { balanceCsv } from "@/server/balance";

// GET /api/balance/export?from=&to=: the balance summary as CSV.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const csv = await balanceCsv(q.get("from"), q.get("to"));
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="retryhawk-balance-${new Date().toISOString().slice(0, 10)}.csv"` } });
}
