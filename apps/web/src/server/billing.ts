import "server-only";
import type Stripe from "stripe";
import { PAID_PLANS, PLANS, TOP_UP, TRIAL, canRecover, monthlyCredits, planOf, type PlanId } from "@retryhawk/core";
import { prisma } from "@retryhawk/db";
import { addCredits, appUrl, stripe } from "@retryhawk/recovery";
import { HttpError, requireMerchant, requireOwner } from "./session";

// Billing for RetryHawk itself, on RetryHawk's own Stripe account (the platform key).
// Plans are monthly subscriptions created through Stripe Checkout; credit packs are
// one-off Checkout payments. Every object carries metadata.retryhawk_merchant so the
// webhook can tell billing events apart from a connected merchant's own events.

const META = "retryhawk_merchant";

function platform() {
  const s = stripe();
  if (!s) throw new HttpError("Billing isn't set up on this server (STRIPE_SECRET_KEY).", 503);
  return s;
}

/** One product and monthly price per plan, created on first use and found again by lookup key. */
async function priceFor(plan: PlanId) {
  const s = platform();
  const p = PLANS[plan];
  const lookup_key = `retryhawk_${plan}_monthly_${p.priceCents}`;
  const found = await s.prices.list({ lookup_keys: [lookup_key], limit: 1 });
  if (found.data[0]) return found.data[0].id;
  const product = await s.products.create({ name: `RetryHawk ${p.name}`, description: `${p.credits.toLocaleString()} credits a month, ${p.feePct}% success fee`, metadata: { retryhawk_plan: plan } });
  const price = await s.prices.create({ product: product.id, currency: "usd", unit_amount: p.priceCents, recurring: { interval: "month" }, lookup_key, metadata: { retryhawk_plan: plan } });
  return price.id;
}

async function billingCustomer() {
  const s = await requireOwner();
  const m = s.merchant;
  if (m.billingCustomerId) return { session: s, customerId: m.billingCustomerId };
  const c = await platform().customers.create({ email: s.user.email, name: m.name, metadata: { [META]: m.id } });
  await prisma().merchant.update({ where: { id: m.id }, data: { billingCustomerId: c.id } });
  return { session: s, customerId: c.id };
}

/** Checkout for a plan, or a plan change on an existing subscription. */
export async function startPlanCheckout(plan: string) {
  if (!PAID_PLANS.includes(plan as PlanId)) throw new HttpError("Choose Starter, Growth or Scale.", 400);
  const { session, customerId } = await billingCustomer();
  const m = session.merchant;
  const s = platform();
  const price = await priceFor(plan as PlanId);

  // Already subscribed: switch plans in place (Stripe prorates the difference).
  if (m.subscriptionId && canRecover(m.subscriptionStatus)) {
    const sub = await s.subscriptions.retrieve(m.subscriptionId);
    await s.subscriptions.update(sub.id, { items: [{ id: sub.items.data[0].id, price }], proration_behavior: "create_prorations", metadata: { [META]: m.id, plan } });
    await syncSubscription(await s.subscriptions.retrieve(sub.id));
    return { url: `${appUrl()}/dashboard/billing?changed=${plan}` };
  }

  const firstTime = !m.trialEndsAt && !m.subscriptionId;
  const checkout = await s.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    line_items: [{ price, quantity: 1 }],
    subscription_data: { metadata: { [META]: m.id, plan }, ...(firstTime ? { trial_period_days: TRIAL.days } : {}) },
    metadata: { [META]: m.id, kind: "plan", plan },
    allow_promotion_codes: true,
    success_url: `${appUrl()}/dashboard/billing?checkout=success`,
    cancel_url: `${appUrl()}/dashboard/billing?checkout=cancelled`,
  });
  return { url: checkout.url! };
}

export async function startTopUpCheckout() {
  const { session, customerId } = await billingCustomer();
  if (!canRecover(session.merchant.subscriptionStatus)) throw new HttpError("Credit packs are added to a plan. Choose a plan first.", 400);
  const checkout = await platform().checkout.sessions.create({
    mode: "payment",
    customer: customerId,
    line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: TOP_UP.priceCents, product_data: { name: `${TOP_UP.credits} RetryHawk credits` } } }],
    payment_intent_data: { metadata: { [META]: session.merchant.id, kind: "topup" } },
    metadata: { [META]: session.merchant.id, kind: "topup", credits: String(TOP_UP.credits) },
    success_url: `${appUrl()}/dashboard/billing?topup=success`,
    cancel_url: `${appUrl()}/dashboard/billing`,
  });
  return { url: checkout.url! };
}

export async function billingPortal() {
  const { customerId } = await billingCustomer();
  const portal = await platform().billingPortal.sessions.create({ customer: customerId, return_url: `${appUrl()}/dashboard/billing` });
  return { url: portal.url };
}

/* ------------------------------ Webhook events ------------------------------- */

function merchantOf(obj: { metadata?: Stripe.Metadata | null } | null | undefined) {
  return obj?.metadata?.[META] ?? null;
}

/** True for events about RetryHawk's own billing (not a connected merchant's business). */
export function isBillingEvent(event: Stripe.Event) {
  if (event.account) return false;
  const o = event.data.object as { object?: string; metadata?: Stripe.Metadata; parent?: { subscription_details?: { metadata?: Stripe.Metadata } } };
  return !!(o.metadata?.[META] || o.parent?.subscription_details?.metadata?.[META]);
}

async function syncSubscription(sub: Stripe.Subscription) {
  const merchantId = merchantOf(sub);
  if (!merchantId) return;
  const plan = planOf(sub.metadata?.plan);
  const ended = ["canceled", "incomplete_expired", "unpaid"].includes(sub.status);
  const periodEnd = (sub.items.data[0] as { current_period_end?: number } | undefined)?.current_period_end;
  await prisma().merchant.update({
    where: { id: merchantId },
    data: {
      subscriptionId: sub.id,
      subscriptionStatus: sub.status,
      plan: ended ? "free" : plan.id,
      stepsPerHour: ended ? 5 : plan.stepsPerHour,
      currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
      trialEndsAt: sub.trial_end ? new Date(sub.trial_end * 1000) : undefined,
      // Without a plan recovery can't run: back to practice mode.
      ...(ended || !canRecover(sub.status) ? { dryRun: true } : {}),
    },
  });
}

async function once(merchantId: string, reason: string, note: string) {
  return (await prisma().creditEntry.count({ where: { merchantId, reason, note } })) === 0;
}

export async function handleBillingEvent(event: Stripe.Event): Promise<string> {
  const db = prisma();
  switch (event.type) {
    case "checkout.session.completed": {
      const cs = event.data.object as Stripe.Checkout.Session;
      const merchantId = merchantOf(cs);
      if (!merchantId) return "no merchant";
      if (cs.metadata?.kind === "topup" && cs.payment_status === "paid") {
        const credits = Number(cs.metadata.credits) || TOP_UP.credits;
        if (await once(merchantId, "topup", cs.id)) await addCredits(merchantId, credits, "topup", { note: cs.id });
        return `topped up ${credits} credits`;
      }
      if (cs.metadata?.kind === "plan" && cs.subscription) {
        const sub = await platform().subscriptions.retrieve(typeof cs.subscription === "string" ? cs.subscription : cs.subscription.id);
        await db.merchant.update({ where: { id: merchantId }, data: { billingCustomerId: typeof cs.customer === "string" ? cs.customer : cs.customer?.id } });
        await syncSubscription(sub);
        if (sub.status === "trialing" && (await once(merchantId, "trial_grant", sub.id))) await addCredits(merchantId, TRIAL.credits, "trial_grant", { note: sub.id });
        await db.auditLog.create({ data: { merchantId, actor: "Billing", action: "billing.subscribed", entity: "merchant", entityId: merchantId, meta: `${sub.metadata.plan} (${sub.status})` } });
        return `subscribed to ${sub.metadata.plan}`;
      }
      return "checkout ignored";
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription;
      await syncSubscription(sub);
      return `subscription ${sub.status}`;
    }
    case "invoice.paid": {
      // A paid month of a plan: fresh credits (plus one month of leftovers) and the guarantee.
      const inv = event.data.object as Stripe.Invoice;
      const meta = inv.parent?.subscription_details?.metadata;
      const merchantId = meta?.[META];
      if (!merchantId || inv.amount_paid <= 0) return "nothing to grant";
      if (!["subscription_create", "subscription_cycle"].includes(inv.billing_reason ?? "")) return "not a monthly charge";
      if (!(await once(merchantId, "plan_grant", inv.id!))) return "already granted";
      const m = await db.merchant.findUniqueOrThrow({ where: { id: merchantId } });
      const plan = planOf(meta?.plan ?? m.plan);
      const { newBalance, expired } = monthlyCredits(plan, m.creditBalance);
      if (expired > 0) await addCredits(merchantId, -expired, "rollover_expired", { note: `${expired} credits older than a month` });
      await addCredits(merchantId, newBalance - (m.creditBalance - expired), "plan_grant", { note: inv.id! });
      if (inv.billing_reason === "subscription_cycle") await applyGuarantee(merchantId, plan.priceCents, inv);
      return `granted ${plan.credits} credits`;
    }
    default:
      return `${event.type} not used for billing`;
  }
}

/**
 * Recovery guarantee: if RetryHawk recovered less than the plan price last month,
 * that month's price comes back as a credit on the company's next invoice.
 */
async function applyGuarantee(merchantId: string, priceCents: number, inv: Stripe.Invoice) {
  const db = prisma();
  const line = inv.lines?.data?.[0];
  const end = new Date((line?.period?.start ?? inv.created) * 1000);
  const start = new Date(end.getTime() - 31 * 86_400_000);
  const recovered = await db.successFee.aggregate({ where: { merchantId, recoveredAt: { gte: start, lt: end }, NOT: { status: "no_fee" } }, _sum: { usdCents: true } });
  const total = recovered._sum.usdCents ?? 0;
  if (total >= priceCents) return;
  const m = await db.merchant.findUniqueOrThrow({ where: { id: merchantId } });
  if (!m.billingCustomerId) return;
  if ((await db.auditLog.count({ where: { merchantId, action: "billing.guarantee", entityId: inv.id! } })) > 0) return;
  await platform().customers.createBalanceTransaction(m.billingCustomerId, {
    amount: -priceCents,
    currency: "usd",
    description: `Recovery guarantee: recovered $${(total / 100).toFixed(2)} last month, below the $${(priceCents / 100).toFixed(0)} plan price`,
  });
  await db.auditLog.create({ data: { merchantId, actor: "Billing", action: "billing.guarantee", entity: "invoice", entityId: inv.id!, meta: `Credited $${(priceCents / 100).toFixed(2)}; recovered $${(total / 100).toFixed(2)}` } });
}

/* ------------------------------- Billing view -------------------------------- */

export async function billingStatus() {
  const s = await requireMerchant();
  const m = await prisma().merchant.findUniqueOrThrow({ where: { id: s.merchant.id } });
  const plan = planOf(m.plan);
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const used = await prisma().creditEntry.aggregate({ where: { merchantId: m.id, at: { gte: monthStart }, delta: { lt: 0 }, NOT: { reason: "rollover_expired" } }, _sum: { delta: true } });
  return {
    plan: plan.id,
    status: m.subscriptionStatus,
    active: canRecover(m.subscriptionStatus),
    trialEndsAt: m.trialEndsAt?.toISOString() ?? null,
    renewsAt: m.currentPeriodEnd?.toISOString() ?? null,
    credits: m.creditBalance,
    usedThisMonth: -(used._sum.delta ?? 0),
    waiverLeftCents: m.feeWaiverLeftCents,
    canManage: s.user.role === "owner",
    billingReady: !!process.env.STRIPE_SECRET_KEY?.trim(),
    hasCustomer: !!m.billingCustomerId,
  };
}
