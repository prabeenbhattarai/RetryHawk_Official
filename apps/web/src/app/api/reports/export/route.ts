import { db, toUsd } from "@/lib/mock/store";
import { csvSafe } from "@/lib/csv";
import { isLive } from "@/server/live";
import { liveExportCsv } from "@/server/live-more";

export async function GET() {
  if (await isLive()) return csvResponse(await liveExportCsv());
  const rows = [
    ["payment_id", "invoice_id", "customer", "email", "country", "plan", "amount", "currency", "amount_usd", "decline_code", "category", "status", "failed_at", "recovered_at", "recovered_by"],
    ...db().payments.map((p) => [
      p.id, p.invoiceId, p.customer.name, p.customer.email, p.customer.country, p.plan, (p.amount / 100).toFixed(2), p.currency,
      (toUsd(p.amount, p.currency) / 100).toFixed(2), p.declineCode, p.category, p.status, p.failedAt, p.recoveredAt ?? "", p.recoveredBy ?? "",
    ]),
  ];
  return csvResponse(rows.map((r) => r.map((c) => `"${csvSafe(c).replace(/"/g, '""')}"`).join(",")).join("\n"));
}

function csvResponse(csv: string) {
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="retryhawk-failed-payments-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
