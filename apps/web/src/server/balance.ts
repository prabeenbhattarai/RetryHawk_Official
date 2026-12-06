import "server-only";
import { CREDIT_LABEL, planOf, type CreditReason } from "@retryhawk/core";
import { prisma } from "@retryhawk/db";
import { stripe } from "@retryhawk/recovery";
import { requireMerchant } from "./session";

// Balance summary: what RetryHawk recovered for a company in a period, exactly how each
// success fee was worked out, where every credit went, and what was billed.

export function period(fromIso?: string | null, toIso?: string | null) {
  const now = new Date();
  const from = fromIso ? new Date(fromIso) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const to = toIso ? new Date(toIso) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { from: isNaN(+from) ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) : from, to: isNaN(+to) ? now : to };
}

export async function balanceSummary(fromIso?: string | null, toIso?: string | null) {
  const s = await requireMerchant();
  const { from, to } = period(fromIso, toIso);
  const db = prisma();
  const merchantId = s.merchant.id;
  const m = await db.merchant.findUniqueOrThrow({ where: { id: merchantId } });

  const [fees, credits] = await Promise.all([
    db.successFee.findMany({ where: { merchantId, recoveredAt: { gte: from, lt: to } }, orderBy: { recoveredAt: "desc" } }),
    db.creditEntry.findMany({ where: { merchantId, at: { gte: from, lt: to } }, orderBy: { at: "desc" }, take: 500 }),
  ]);
  const payments = await db.failedPayment.findMany({ where: { id: { in: fees.map((f) => f.failedPaymentId) } }, include: { customer: true } });
  const byId = new Map(payments.map((p) => [p.id, p]));

  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const charged = fees.filter((f) => f.status !== "no_fee");
  const recoveredUsd = sum(fees.map((f) => f.usdCents));
  const byRetryHawkUsd = sum(charged.map((f) => f.usdCents));
  const waived = sum(charged.map((f) => f.waivedCents));
  const feeTotal = sum(fees.map((f) => f.feeCents));

  const usage = new Map<string, { credits: number; count: number }>();
  let granted = 0;
  for (const c of credits) {
    if (c.delta > 0) granted += c.delta;
    else {
      const u = usage.get(c.reason) ?? { credits: 0, count: 0 };
      u.credits += -c.delta;
      u.count++;
      usage.set(c.reason, u);
    }
  }

  // Subscription and credit-pack charges, and guarantee credits, straight from Stripe.
  let invoices: { id: string; number: string | null; date: string; totalCents: number; status: string | null; url: string | null; lines: string[] }[] = [];
  let adjustments: { date: string; amountCents: number; description: string | null }[] = [];
  let stripeNote: string | null = null;
  if (m.billingCustomerId) {
    try {
      const st = stripe();
      if (st) {
        const created = { gte: Math.floor(+from / 1000), lt: Math.floor(+to / 1000) };
        const [inv, bal] = await Promise.all([
          st.invoices.list({ customer: m.billingCustomerId, created, limit: 50 }),
          st.customers.listBalanceTransactions(m.billingCustomerId, { limit: 50 }),
        ]);
        invoices = inv.data.map((i) => ({
          id: i.id ?? "",
          number: i.number,
          date: new Date(i.created * 1000).toISOString(),
          totalCents: i.total,
          status: i.status,
          url: i.hosted_invoice_url ?? null,
          lines: i.lines.data.map((l) => l.description ?? "").filter(Boolean).slice(0, 6),
        }));
        adjustments = bal.data.filter((b) => b.created * 1000 >= +from && b.created * 1000 < +to && b.type === "adjustment").map((b) => ({ date: new Date(b.created * 1000).toISOString(), amountCents: b.amount, description: b.description }));
      }
    } catch (e) {
      stripeNote = "Couldn't load invoices from Stripe right now.";
      console.error("[balance] stripe", e instanceof Error ? e.message : e);
    }
  }

  return {
    period: { from: from.toISOString(), to: to.toISOString() },
    plan: planOf(m.plan),
    totals: {
      recoveredUsdCents: recoveredUsd,
      byRetryHawkUsdCents: byRetryHawkUsd,
      byCustomerUsdCents: recoveredUsd - byRetryHawkUsd,
      waivedUsdCents: waived,
      feeUsdCents: feeTotal,
      netUsdCents: recoveredUsd - feeTotal,
      payments: fees.length,
      creditsGranted: granted,
      creditsUsed: sum([...usage.values()].map((u) => u.credits)),
      creditBalance: m.creditBalance,
      waiverLeftCents: m.feeWaiverLeftCents,
    },
    fees: fees.map((f) => {
      const p = byId.get(f.failedPaymentId);
      return {
        id: f.id,
        paymentId: f.failedPaymentId,
        customer: p?.customer.name ?? p?.customer.email ?? "Customer",
        invoice: p?.externalInvoiceId ?? "",
        recoveredAt: f.recoveredAt.toISOString(),
        amountMinor: f.amountMinor,
        currency: f.currency,
        usdCents: f.usdCents,
        waivedCents: f.waivedCents,
        feePct: f.feePct,
        feeCents: f.feeCents,
        recoveredBy: f.recoveredBy,
        status: f.status,
      };
    }),
    usage: [...usage.entries()].map(([reason, u]) => ({ reason, label: CREDIT_LABEL[reason as CreditReason] ?? reason.replace(/_/g, " "), ...u })).sort((a, b) => b.credits - a.credits),
    credits: credits.slice(0, 200).map((c) => ({ id: c.id, at: c.at.toISOString(), delta: c.delta, balanceAfter: c.balanceAfter, reason: c.reason, label: CREDIT_LABEL[c.reason as CreditReason] ?? c.reason.replace(/_/g, " "), paymentId: c.failedPaymentId, note: c.note })),
    invoices,
    adjustments,
    stripeNote,
  };
}

export async function balanceCsv(fromIso?: string | null, toIso?: string | null) {
  const b = await balanceSummary(fromIso, toIso);
  const money = (c: number) => (c / 100).toFixed(2);
  const rows: (string | number)[][] = [
    ["type", "date", "customer", "invoice", "amount", "currency", "amount_usd", "recovered_by", "waived_usd", "fee_pct", "fee_usd", "credits", "balance_after", "note"],
    ...b.fees.map((f) => ["success_fee", f.recoveredAt, f.customer, f.invoice, (f.amountMinor / 100).toFixed(2), f.currency, money(f.usdCents), f.recoveredBy, money(f.waivedCents), f.feePct, money(f.feeCents), "", "", f.status]),
    ...b.credits.map((c) => ["credits", c.at, "", "", "", "", "", "", "", "", "", c.delta, c.balanceAfter, `${c.label}${c.note ? `: ${c.note}` : ""}`]),
    ...b.invoices.map((i) => ["invoice", i.date, "", i.number ?? i.id, money(i.totalCents), "USD", money(i.totalCents), "", "", "", "", "", "", i.status ?? ""]),
  ];
  return rows.map((r) => r.map((c) => `"${String(c).replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`).join(",")).join("\n");
}
