import { db, toUsd } from "@/lib/mock/store";

export async function GET() {
  const rows = [
    ["payment_id", "invoice_id", "customer", "email", "country", "plan", "amount", "currency", "amount_usd", "decline_code", "category", "status", "failed_at", "recovered_at", "recovered_by"],
    ...db().payments.map((p) => [
      p.id, p.invoiceId, p.customer.name, p.customer.email, p.customer.country, p.plan, (p.amount / 100).toFixed(2), p.currency,
      (toUsd(p.amount, p.currency) / 100).toFixed(2), p.declineCode, p.category, p.status, p.failedAt, p.recoveredAt ?? "", p.recoveredBy ?? "",
    ]),
  ];
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="retryhawk-failed-payments-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
