import "server-only";
import { csvSafe } from "@/lib/csv";
import type Stripe from "stripe";
import { chooseTemplate, renderTemplate } from "@retryhawk/core";
import { prisma } from "@retryhawk/db";
import { cardLinkFor, connectConfigured, disconnectStripe, readSettings, sendMessage, stripe, stripeAccountOpts } from "@retryhawk/recovery";
import { buildReports } from "@/lib/reports";
import { seedIntegrations } from "@/lib/mock/seed";
import type { Card, ExpiringCard, Integration } from "@/lib/types";
import { paymentInclude, toPayment, usdCents } from "./live";
import { HttpError, requireMerchant, requireWriter } from "./session";
import { accountScope } from "./scope";

// Real-data versions of Reports, Integrations, Pre-dunning, search and CSV export,
// all scoped to the signed-in user's company.

const DAY = 86_400_000;

async function loadPayments() {
  const sc = await accountScope();
  const rows = await prisma().failedPayment.findMany({ where: sc.payments, include: paymentInclude, orderBy: { failedAt: "desc" }, take: 5000 });
  return rows.map(toPayment);
}

/* --------------------------------- Reports ---------------------------------- */

export async function liveReports() {
  const { merchant } = await requireMerchant();
  return buildReports(await loadPayments(), usdCents);
}

export async function liveExportCsv() {
  const { merchant } = await requireMerchant();
  const ps = await loadPayments();
  const rows = [
    ["payment_id", "invoice_id", "customer", "email", "country", "plan", "amount", "currency", "amount_usd", "decline_code", "category", "status", "failed_at", "recovered_at", "recovered_by"],
    ...ps.map((p) => [
      p.id, p.invoiceId, p.customer.name, p.customer.email, p.customer.country, p.plan, (p.amount / 100).toFixed(2), p.currency,
      (usdCents(p.amount, p.currency) / 100).toFixed(2), p.declineCode, p.category, p.status, p.failedAt, p.recoveredAt ?? "", p.recoveredBy ?? "",
    ]),
  ];
  return rows.map((r) => r.map((c) => `"${csvSafe(c).replace(/"/g, '""')}"`).join(",")).join("\n");
}

/* ---------------------------------- Search ---------------------------------- */

export async function liveSearch(q: string) {
  const sc = await accountScope();
  if (!q) return { payments: [] };
  const rows = await prisma().failedPayment.findMany({
    where: {
      ...sc.payments,
      OR: [
        { externalInvoiceId: { contains: q, mode: "insensitive" } },
        { customer: { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } },
      ],
    },
    include: { customer: true },
    orderBy: { failedAt: "desc" },
    take: 6,
  });
  return {
    payments: rows.map((r) => ({
      id: r.id, name: r.customer.name ?? r.customer.email ?? r.customer.externalId, email: r.customer.email ?? "", status: r.status,
      usd: usdCents(r.amountMinor, r.currency), amount: r.amountMinor, currency: r.currency,
    })),
  };
}

/* ------------------------------- Integrations ------------------------------- */

// What actually works today. Everything else in the catalog shows as "coming soon"
// rather than pretending to be connected.
const BUILT = new Set(["stripe", "resend"]);

export async function liveIntegrations(): Promise<Integration[]> {
  const { merchant } = await requireMerchant();
  const conn = await prisma().connection.findFirst({ where: { merchantId: merchant.id, provider: "stripe", status: "active" }, orderBy: { connectedAt: "desc" } });
  const from = process.env.EMAIL_FROM?.trim();
  return seedIntegrations(Date.now()).map((i): Integration => {
    const base = { ...i, account: undefined, connectedAt: undefined };
    if (i.id === "stripe") {
      if (conn) {
        const acct = conn.externalAccountId === "self" ? "Platform account (development)" : `${conn.externalAccountId} · ${conn.livemode ? "live mode" : "test mode"}`;
        return { ...base, status: "connected", account: acct, connectedAt: conn.connectedAt.toISOString() };
      }
      return { ...base, status: "available", description: connectConfigured() ? base.description : `${base.description} (Stripe Connect isn't configured on this server yet.)` };
    }
    if (i.id === "resend") {
      return process.env.RESEND_API_KEY ? { ...base, status: "connected", account: from ? `Sending as ${from}` : "Platform sender" } : { ...base, status: "coming_soon", description: "Emails are printed to the server log until RESEND_API_KEY is set." };
    }
    return { ...base, status: BUILT.has(i.id) ? "available" : "coming_soon" };
  });
}

export async function liveIntegrationToggle(id: string, connect: boolean): Promise<Integration> {
  const s = await requireMerchant();
  if (id !== "stripe") throw new HttpError("This integration is on our roadmap. We'll email you when it ships.", 400);
  if (s.user.role !== "owner") throw new HttpError("Only the account owner can disconnect Stripe.", 403, "forbidden");
  if (connect) throw new HttpError("Use Connect Stripe to approve access on Stripe.", 400);
  await disconnectStripe(s.merchant.id).catch((e: Error) => {
    throw new HttpError(e.message, 400);
  });
  const list = await liveIntegrations();
  return list.find((i) => i.id === "stripe")!;
}

/* -------------------------------- Pre-dunning ------------------------------- */

// Cards on active subscriptions that expire within 60 days, read from the
// connected Stripe account. Reminder state lives in the audit log.

type Sub = Stripe.Subscription & { customer: Stripe.Customer | Stripe.DeletedCustomer | string };

function cardOf(sub: Sub): Stripe.PaymentMethod.Card | null {
  const pm = sub.default_payment_method;
  if (pm && typeof pm !== "string" && pm.card) return pm.card;
  const c = sub.customer;
  if (c && typeof c !== "string" && !c.deleted) {
    const dpm = c.invoice_settings?.default_payment_method;
    if (dpm && typeof dpm !== "string" && dpm.card) return dpm.card;
  }
  return null;
}

function monthlyMinor(sub: Sub) {
  let total = 0;
  for (const it of sub.items.data) {
    const unit = it.price.unit_amount ?? 0;
    const qty = it.quantity ?? 1;
    const r = it.price.recurring;
    const perMonth = !r ? 0 : r.interval === "year" ? 1 / 12 : r.interval === "week" ? 52 / 12 : r.interval === "day" ? 30 : 1;
    total += (unit * qty * perMonth) / (r?.interval_count ?? 1);
  }
  return Math.round(total);
}

async function connectedAccount(merchantId: string) {
  const conn = await prisma().connection.findFirst({ where: { merchantId, provider: "stripe", status: "active" }, orderBy: { connectedAt: "desc" } });
  const s = stripe();
  return conn && s ? { s, acct: conn.externalAccountId } : null;
}

export async function liveExpiring(): Promise<ExpiringCard[]> {
  const { merchant } = await requireMerchant();
  const c = await connectedAccount(merchant.id);
  if (!c) return [];
  const subs = await c.s.subscriptions.list(
    { status: "active", limit: 100, expand: ["data.default_payment_method", "data.customer", "data.customer.invoice_settings.default_payment_method"] },
    stripeAccountOpts(c.acct),
  );
  const logs = await prisma().auditLog.findMany({ where: { merchantId: merchant.id, action: { in: ["predunning.sent", "predunning.updated"] } }, select: { action: true, entityId: true, meta: true } });
  const now = Date.now();
  const out: ExpiringCard[] = [];
  for (const sub of subs.data as Sub[]) {
    const card = cardOf(sub);
    if (!card) continue;
    const expiresAt = Date.UTC(card.exp_year, card.exp_month, 1) - 1; // end of the expiry month
    const daysLeft = Math.ceil((expiresAt - now) / DAY);
    if (daysLeft < 0 || daysLeft > 60) continue;
    const cust = typeof sub.customer === "string" || sub.customer.deleted ? null : sub.customer;
    const mine = logs.filter((l) => l.entityId === sub.id);
    const sent = mine.filter((l) => l.action === "predunning.sent").map((l) => Number(l.meta) || 0);
    const brand = (["visa", "mastercard", "amex", "discover", "rupay"].includes(card.brand) ? card.brand : "visa") as Card["brand"];
    out.push({
      id: sub.id,
      customer: {
        id: cust?.id ?? String(sub.customer), name: cust?.name ?? cust?.email ?? "Customer", email: cust?.email ?? "", phone: cust?.phone ?? undefined,
        country: cust?.address?.country ?? "US", locale: cust?.preferred_locales?.[0] ?? "en", timezone: "UTC", ltv: 0,
      },
      card: { brand, last4: card.last4, expMonth: card.exp_month, expYear: card.exp_year, funding: card.funding as Card["funding"] },
      mrr: monthlyMinor(sub),
      currency: sub.currency.toUpperCase(),
      daysLeft,
      remindersSent: sent,
      status: mine.some((l) => l.action === "predunning.updated") ? "updated" : sent.length ? "reminded" : "pending",
      autoUpdaterEligible: ["visa", "mastercard", "discover"].includes(card.brand),
    });
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

export async function liveExpiringAct(id: string, action: "remind" | "updated"): Promise<ExpiringCard> {
  await requireWriter();
  const s = await requireMerchant();
  const list = await liveExpiring();
  const e = list.find((x) => x.id === id);
  if (!e) throw new HttpError("That subscription no longer has an expiring card.", 404);
  const db = prisma();
  if (action === "updated") {
    await db.auditLog.create({ data: { merchantId: s.merchant.id, actor: s.user.name, action: "predunning.updated", entity: "subscription", entityId: id, meta: `Card •••• ${e.card.last4}` } });
    return { ...e, status: "updated" };
  }
  if (!e.customer.email) throw new HttpError("This customer has no email address in Stripe.", 400);

  const settings = readSettings(s.merchant);
  const brandName = settings.branding.brandName || s.merchant.name;
  const templates = await db.template.findMany({ where: { merchantId: s.merchant.id, channel: "email" } });
  const tpl = templates.find((t) => t.key === "tpl_expiring") ?? chooseTemplate(templates, { purpose: "card_update_link", channel: "email", locale: e.customer.locale });
  const exp = `${String(e.card.expMonth).padStart(2, "0")}/${String(e.card.expYear).slice(-2)}`;
  const portal = cardLinkFor(s.merchant.id, e.customer.id);
  const vars = { customerName: e.customer.name, amountMinor: e.mrr, currency: e.currency, planName: null, cardLast4: e.card.last4, cardExp: exp, merchantName: brandName, updateLink: portal, pauseDate: null };
  const msg = tpl
    ? renderTemplate({ channel: "email", subject: tpl.subject ?? undefined, preheader: tpl.preheader ?? undefined, body: tpl.body }, vars, { primary: settings.branding.primary })
    : { subject: `Your card ending ${e.card.last4} expires soon`, text: `Hi ${e.customer.name},\n\nYour card ending ${e.card.last4} expires ${exp}. Update it here so your subscription keeps running: ${portal}\n\n${brandName}` };
  const res = await sendMessage({ toCustomer: true, dryRun: s.merchant.dryRun, channel: "email", to: e.customer.email, subject: msg.subject, text: msg.text, html: "html" in msg ? msg.html : undefined, fromName: brandName });
  if (!res.ok) throw new HttpError(`The reminder couldn't be sent: ${res.error ?? "unknown error"}`, 502);
  await db.auditLog.create({ data: { merchantId: s.merchant.id, actor: s.user.name, action: "predunning.sent", entity: "subscription", entityId: id, meta: String(e.daysLeft) } });
  return { ...e, status: "reminded", remindersSent: [...e.remindersSent, e.daysLeft] };
}
