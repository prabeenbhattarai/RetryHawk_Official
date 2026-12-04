import { handle } from "@/lib/server/http";
import { db, toUsd } from "@/lib/mock/store";
import { isLive } from "@/server/live";
import { liveSearch } from "@/server/live-more";

export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").toLowerCase().trim();
  return handle(async () => {
    if (await isLive()) return liveSearch(q);
    if (!q) return { payments: [] };
    const payments = db()
      .payments.filter((p) => p.customer.name.toLowerCase().includes(q) || p.customer.email.toLowerCase().includes(q) || p.invoiceId.toLowerCase().includes(q))
      .slice(0, 6)
      .map((p) => ({ id: p.id, name: p.customer.name, email: p.customer.email, status: p.status, usd: toUsd(p.amount, p.currency), amount: p.amount, currency: p.currency }));
    return { payments };
  });
}
