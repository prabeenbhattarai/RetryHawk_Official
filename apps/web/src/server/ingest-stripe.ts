import "server-only";
import type Stripe from "stripe";
import { isBillingEvent, handleBillingEvent } from "./billing";
import { approxUsd, buildPlan, canRecover, classifyDecline, decide, pickSequence, planOf, timezoneForCountry, type PlanStep, type StepKind } from "@retryhawk/core";
import { prisma, type Connection, type Prisma } from "@retryhawk/db";
import { decisionContextFrom, markConnectionRevoked, stripe as stripeClient, stripeAccountOpts, refreshPaydayProfile, recordSuccessFee, chargeCredits } from "@retryhawk/recovery";

// Stripe webhook ingest.
//
//   verify signature (route) -> store event once -> find merchant ->
//   route by type -> write customer / failed payment / plan -> mark processed
//
// Every event is stored before it's handled, keyed by Stripe's event id, so
// a re-delivered event is recognised and never processed twice. Events that
// failed halfway are reprocessed when Stripe delivers them again.

export interface IngestResult {
  status: "processed" | "duplicate" | "ignored" | "failed";
  detail: string;
  paymentId?: string;
}

const DAY = 86_400_000;
const json = (v: unknown) => v as Prisma.InputJsonValue;

export async function ingestStripeEvent(event: Stripe.Event): Promise<IngestResult> {
  const db = prisma();
  const accountId = event.account ?? "self";
  const connection = await db.connection.findUnique({ where: { provider_externalAccountId: { provider: "stripe", externalAccountId: accountId } } });

  const key = { provider_externalEventId: { provider: "stripe" as const, externalEventId: event.id } };
  const existing = await db.webhookEvent.findUnique({ where: key });
  if (existing && (existing.status === "processed" || existing.status === "ignored")) {
    return { status: "duplicate", detail: `Event ${event.id} was already ${existing.status}` };
  }
  let stored = existing;
  if (!stored) {
    try {
      stored = await db.webhookEvent.create({
        data: { provider: "stripe", externalEventId: event.id, type: event.type, livemode: event.livemode, payload: json(event), merchantId: isBillingEvent(event) ? null : connection?.merchantId, accountId },
      });
    } catch (e) {
      // Two deliveries raced; the other one is handling it.
      if ((e as { code?: string }).code === "P2002") return { status: "duplicate", detail: `Event ${event.id} is already being processed` };
      throw e;
    }
  }

  const finish = async (status: "processed" | "ignored" | "failed", detail: string, paymentId?: string): Promise<IngestResult> => {
    await db.webhookEvent.update({ where: { id: stored!.id }, data: { status, error: status === "processed" ? null : detail, processedAt: new Date() } });
    return { status, detail, paymentId };
  };

  // RetryHawk's own billing (plans, credit packs) on the platform account.
  if (isBillingEvent(event)) {
    try {
      return finish("processed", `Billing: ${await handleBillingEvent(event)}`);
    } catch (e) {
      console.error("[billing webhook]", event.id, e);
      await finish("failed", e instanceof Error ? e.message : "Billing event failed");
      throw e; // Stripe retries it
    }
  }

  if (event.type === "account.application.deauthorized") {
    await markConnectionRevoked(accountId);
    return finish("processed", `Stripe account ${accountId} removed RetryHawk`);
  }
  if (!connection) return finish("ignored", `No merchant is connected for Stripe account "${accountId}". Run the db seed or connect the account.`);
  if (connection.status !== "active") return finish("ignored", `The connection for ${accountId} is ${connection.status}`);
  if (event.livemode && !connection.livemode) return finish("ignored", "Live-mode event received on a test-mode connection");
  if (BUSINESS_EVENTS.has(event.type)) {
    // The dashboard's numbers are out of date now; it offers the user a reload.
    // Best effort: a failed stamp must never block recovery work on this event.
    await db.merchant.update({ where: { id: connection.merchantId }, data: { stripeChangedAt: new Date() } }).catch((e) => console.error("[stripe webhook] changedAt", e));
  }

  try {
    const r = await route(event, connection);
    return finish(r.status === "ignored" ? "ignored" : "processed", r.detail, r.paymentId);
  } catch (e) {
    await finish("failed", e instanceof Error ? e.message : String(e));
    throw e; // non-2xx so Stripe retries the delivery
  }
}

/** Events that change MRR, revenue, subscriptions or payment health. */
const BUSINESS_EVENTS = new Set([
  "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted",
  "customer.subscription.paused", "customer.subscription.resumed", "customer.subscription.trial_will_end",
  "invoice.paid", "invoice.payment_succeeded", "invoice.payment_failed", "invoice.voided", "invoice.marked_uncollectible",
  "charge.refunded", "charge.dispute.created", "charge.dispute.closed",
]);

async function route(event: Stripe.Event, conn: Connection): Promise<Omit<IngestResult, "status"> & { status: "processed" | "ignored" }> {
  switch (event.type) {
    case "invoice.payment_failed":
      return onInvoiceFailed(event, conn);
    case "invoice.paid":
    case "invoice.payment_succeeded":
      return onInvoicePaid(event, conn);
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return onSubscriptionChanged(event, conn);
    case "charge.dispute.created":
    case "charge.dispute.closed":
      return onDispute(event, conn);
    default:
      return { status: "ignored", detail: `${event.type} is not used by RetryHawk` };
  }
}

/* --------------------------- invoice.payment_failed -------------------------- */

interface DeclineDetails {
  declineCode?: string;
  networkAdvice?: string | null;
  card?: { brand?: string | null; last4?: string | null; exp_month?: number; exp_year?: number; funding?: string | null; country?: string | null } | null;
  source: string;
}

/** The invoice event doesn't say why it failed. Look up the payment attempt behind it. */
async function fetchDeclineDetails(invoice: Stripe.Invoice, accountId: string): Promise<DeclineDetails> {
  const stripe = stripeClient();
  if (!stripe || !invoice.id) return { source: "STRIPE_SECRET_KEY not set, decline code unknown" };
  try {
    const opts = stripeAccountOpts(accountId);
    const payments = await stripe.invoicePayments.list({ invoice: invoice.id, limit: 5 }, opts);
    const latest = [...payments.data].sort((a, b) => b.created - a.created).find((p) => p.payment.type === "payment_intent" && p.payment.payment_intent);
    const piRef = latest?.payment.payment_intent;
    if (!piRef) return { source: "No PaymentIntent on this invoice yet" };
    const pi = await stripe.paymentIntents.retrieve(typeof piRef === "string" ? piRef : piRef.id, { expand: ["latest_charge"] }, opts);
    const lpe = pi.last_payment_error;
    const charge = typeof pi.latest_charge === "object" ? pi.latest_charge : null;
    const raw = lpe?.decline_code ?? lpe?.code ?? charge?.failure_code ?? undefined;
    return {
      declineCode: raw === "card_declined" ? "generic_decline" : raw,
      networkAdvice: lpe?.network_advice_code ?? charge?.outcome?.network_advice_code ?? null,
      card: charge?.payment_method_details?.card ?? lpe?.payment_method?.card ?? null,
      source: `PaymentIntent ${pi.id}`,
    };
  } catch (e) {
    return { source: `Stripe lookup failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : v?.id ?? null);

async function onInvoiceFailed(event: Stripe.Event, conn: Connection) {
  const db = prisma();
  const inv = event.data.object as Stripe.Invoice;
  const customerExt = idOf(inv.customer as string | Stripe.Customer | null);
  if (!inv.id || !customerExt) return { status: "ignored" as const, detail: "Invoice has no id or customer" };
  if (inv.status === "paid" || inv.status === "void") return { status: "ignored" as const, detail: `Invoice is already ${inv.status}` };

  const merchant = await db.merchant.findUniqueOrThrow({ where: { id: conn.merchantId } });
  const finalization = inv.last_finalization_error;
  const details: DeclineDetails = finalization?.decline_code || finalization?.code
    ? { declineCode: finalization.decline_code ?? finalization.code ?? undefined, networkAdvice: finalization.network_advice_code ?? null, source: "invoice last_finalization_error" }
    : await fetchDeclineDetails(inv, conn.externalAccountId);
  const declineCode = details.declineCode ?? "generic_decline";
  const info = classifyDecline(declineCode);
  const failedAt = new Date(event.created * 1000);
  const country = inv.customer_address?.country ?? details.card?.country ?? null;
  const subscriptionId = idOf(inv.parent?.subscription_details?.subscription as string | Stripe.Subscription | undefined);
  const planName = inv.lines?.data?.[0]?.description ?? null;

  const customer = await db.customer.upsert({
    where: { merchantId_provider_externalId: { merchantId: conn.merchantId, provider: "stripe", externalId: customerExt } },
    update: { email: inv.customer_email ?? undefined, name: inv.customer_name ?? undefined, country: country ?? undefined },
    create: {
      merchantId: conn.merchantId, provider: "stripe", externalId: customerExt, email: inv.customer_email, name: inv.customer_name,
      country, timezone: country ? timezoneForCountry(country) : null, consentEmail: true,
    },
  });

  const existing = await db.failedPayment.findUnique({ where: { merchantId_provider_externalInvoiceId: { merchantId: conn.merchantId, provider: "stripe", externalInvoiceId: inv.id } } });
  if (existing) {
    // A further failure on an invoice we already track: Stripe's own retry or one of ours.
    const ourRetries = await db.retryAttempt.count({ where: { failedPaymentId: existing.id } });
    const providerRetrying = inv.attempt_count > ourRetries + 1;
    await db.failedPayment.update({
      where: { id: existing.id },
      data: {
        declineCode, declineCategory: info.category, networkAdvice: details.networkAdvice ?? existing.networkAdvice,
        amountChangedSinceFailure: existing.amountChangedSinceFailure || inv.amount_due !== existing.amountMinor,
        events: { create: { type: "webhook", title: `Payment failed again (attempt ${inv.attempt_count})`, detail: `${info.label} (${declineCode})`, result: "failed", actor: "Stripe" } },
      },
    });
    if (providerRetrying && !conn.providerRetriesEnabled) {
      await db.connection.update({ where: { id: conn.id }, data: { providerRetriesEnabled: true } });
      await db.auditLog.create({ data: { merchantId: conn.merchantId, actor: "Engine", action: "provider_retries.detected", entity: "connection", entityId: conn.id, meta: `Stripe made attempt ${inv.attempt_count} on ${inv.id} without RetryHawk` } });
    }
    return { status: "processed" as const, detail: `Updated existing recovery for ${inv.id}`, paymentId: existing.id };
  }

  const amountUsd = approxUsd(inv.amount_due, inv.currency);
  const sequences = await db.sequence.findMany({ where: { merchantId: conn.merchantId } });
  const seq = pickSequence(sequences.map((s) => ({ ...s, minAmountUsd: s.minAmountUsd })), info.category, amountUsd);
  const timezone = customer.timezone ?? timezoneForCountry(customer.country, merchant.timezone);
  const plan = seq ? buildPlan({ failedAt, declineCode, timezone }, seq.steps as unknown as PlanStep[]) : [];
  const priorFailures = await db.failedPayment.count({ where: { customerId: customer.id, failedAt: { gte: new Date(failedAt.getTime() - 365 * DAY) } } });
  if (priorFailures !== customer.priorFailures12m) await db.customer.update({ where: { id: customer.id }, data: { priorFailures12m: priorFailures } });

  const card = details.card;
  const payment = await db.failedPayment.create({
    data: {
      merchantId: conn.merchantId,
      accountId: conn.externalAccountId,
      customerId: customer.id,
      provider: "stripe",
      externalInvoiceId: inv.id,
      externalSubscriptionId: subscriptionId,
      planName,
      amountMinor: inv.amount_due,
      currency: inv.currency.toUpperCase(),
      declineCode,
      declineCategory: info.category,
      networkAdvice: details.networkAdvice ?? null,
      cardBrand: card?.brand ?? null,
      cardLast4: card?.last4 ?? null,
      cardExpMonth: card?.exp_month ?? null,
      cardExpYear: card?.exp_year ?? null,
      cardFunding: card?.funding ?? null,
      failedAt,
      sequenceId: seq?.id,
      jobs: { create: plan.map((j) => ({ stepId: j.stepId, type: j.type, label: j.label, runAt: j.runAt, smart: !!j.smart, templateKey: j.templateId ?? null })) },
      events: {
        create: [
          { at: failedAt, type: "webhook", title: "invoice.payment_failed received", detail: `Stripe event ${event.id}, signature verified, stored once`, result: "info", actor: "Stripe" },
          { at: new Date(failedAt.getTime() + 1), type: "classified", title: `Classified as ${info.category}`, detail: `${info.label} (${declineCode}). ${info.advice} Source: ${details.source}.`, result: "info", actor: "Engine" },
          {
            at: new Date(failedAt.getTime() + 2),
            type: "scheduled",
            title: seq ? `Enrolled in "${seq.name}"` : "No sequence matched",
            detail: seq ? `${plan.length} steps planned` : "Create a default sequence so failures are recovered",
            result: seq ? "info" : "warning",
            actor: "Engine",
          },
        ],
      },
    },
    include: { jobs: { orderBy: { runAt: "asc" } }, customer: true },
  });

  // Learn when this customer's money usually arrives (their Stripe history plus ours),
  // before the first decision so it already uses it. Never blocks the webhook.
  // Growth and Scale only, on a paid plan; 2 credits when it actually reads their history.
  if (planOf(merchant.plan).features.paydayLearning && canRecover(merchant.subscriptionStatus)) {
    const before = (customer.paydayProfile as { updatedAt?: string } | null)?.updatedAt;
    const learned = await refreshPaydayProfile(customer.id).catch(() => null);
    if (learned && learned.updatedAt !== before) await chargeCredits(merchant, "payday", payment.id).catch(() => null);
    payment.customer.paydayProfile = (learned ?? null) as typeof payment.customer.paydayProfile;
  }

  // Run the engine once on the first step, so the dashboard can show what
  // will happen and why. The worker decides again when the step is due.
  const first = payment.jobs[0];
  if (first) {
    const ctx = decisionContextFrom(
      { payment, customer: payment.customer, merchant, connection: conn, endAction: (seq?.endAction as "cancel" | "pause" | "unpaid") ?? "cancel", retriesLast30d: 0 },
      { kind: first.type as StepKind, label: first.label, runAt: first.runAt, source: "sequence", smart: first.smart },
      first.runAt,
    );
    await db.failedPayment.update({ where: { id: payment.id }, data: { lastDecision: json(decide(ctx)) } });
  }
  await db.auditLog.create({ data: { merchantId: conn.merchantId, actor: "Stripe", action: "payment.failed", entity: "failed_payment", entityId: payment.id, meta: `${inv.id} ${declineCode}` } });
  return { status: "processed" as const, detail: `Recovery started for ${inv.id} (${declineCode}, ${plan.length} steps)`, paymentId: payment.id };
}

/* ------------------------------- invoice.paid -------------------------------- */

async function onInvoicePaid(event: Stripe.Event, conn: Connection) {
  const db = prisma();
  const inv = event.data.object as Stripe.Invoice;
  if (!inv.id) return { status: "ignored" as const, detail: "Invoice has no id" };
  const p = await db.failedPayment.findUnique({
    where: { merchantId_provider_externalInvoiceId: { merchantId: conn.merchantId, provider: "stripe", externalInvoiceId: inv.id } },
    include: { retryAttempts: { orderBy: { attemptedAt: "desc" }, take: 1 }, messages: { where: { clickedAt: { not: null } }, orderBy: { clickedAt: "desc" }, take: 1 } },
  });
  if (!p) return { status: "ignored" as const, detail: "Paid invoice was never in recovery" };
  if (p.status === "recovered") return { status: "ignored" as const, detail: "Already marked recovered" };

  const paidAt = new Date(event.created * 1000);
  const recentRetry = p.retryAttempts[0]?.succeeded && paidAt.getTime() - p.retryAttempts[0].attemptedAt.getTime() < 15 * 60_000;
  const recentClick = p.messages[0]?.clickedAt && paidAt.getTime() - p.messages[0].clickedAt.getTime() < 2 * DAY;
  const recoveredBy = recentRetry ? "retry" : recentClick ? p.messages[0].channel : "organic";

  await db.$transaction([
    db.failedPayment.update({
      where: { id: p.id },
      data: {
        status: "recovered", recoveredAt: paidAt, recoveredAmountMinor: inv.amount_paid, recoveredBy,
        events: { create: { at: paidAt, type: "recovered", title: "invoice.paid, payment recovered", detail: `Attributed to ${recoveredBy}. Remaining steps cancelled.`, result: "success", actor: "Stripe" } },
      },
    }),
    db.scheduledJob.updateMany({ where: { failedPaymentId: p.id, status: "scheduled" }, data: { status: "cancelled" } }),
    db.review.updateMany({ where: { failedPaymentId: p.id, status: "pending" }, data: { status: "expired", decidedAt: paidAt, decidedBy: "Engine", resolution: "Invoice was paid before review" } }),
  ]);
  // RetryHawk's fee on this recovery (none if the customer paid on their own).
  await recordSuccessFee(p.id).catch((e) => console.error("[success fee]", p.id, e));
  // A recovery is the best evidence of when this customer's money arrives: relearn now.
  const pm = await db.merchant.findUnique({ where: { id: p.merchantId }, select: { plan: true } });
  if (planOf(pm?.plan).features.paydayLearning) await refreshPaydayProfile(p.customerId, { force: true }).catch(() => null);
  return { status: "processed" as const, detail: `Recovered ${inv.id} via ${recoveredBy}`, paymentId: p.id };
}

/* --------------------------- subscription changes ---------------------------- */

async function onSubscriptionChanged(event: Stripe.Event, conn: Connection) {
  const db = prisma();
  const sub = event.data.object as Stripe.Subscription;
  const status = event.type === "customer.subscription.deleted" ? "canceled" : sub.cancel_at_period_end ? "cancel_at_period_end" : sub.status;
  const open = await db.failedPayment.findMany({ where: { merchantId: conn.merchantId, externalSubscriptionId: sub.id, status: { in: ["active", "paused"] } } });
  if (!open.length) return { status: "ignored" as const, detail: "No open recovery for this subscription" };
  for (const p of open) {
    const cancelled = status === "canceled";
    await db.$transaction([
      db.failedPayment.update({
        where: { id: p.id },
        data: {
          subscriptionStatus: status,
          ...(cancelled ? { status: "lost" as const } : {}),
          events: { create: { type: "webhook", title: cancelled ? "Subscription cancelled in Stripe, recovery stopped" : `Subscription is now ${status.replace(/_/g, " ")}`, result: cancelled ? "failed" : "info", actor: "Stripe" } },
        },
      }),
      ...(cancelled ? [db.scheduledJob.updateMany({ where: { failedPaymentId: p.id, status: "scheduled" }, data: { status: "cancelled" } })] : []),
    ]);
  }
  return { status: "processed" as const, detail: `Subscription ${sub.id} is ${status}; updated ${open.length} recovery(s)` };
}

/* ---------------------------------- disputes --------------------------------- */

async function onDispute(event: Stripe.Event, conn: Connection) {
  const db = prisma();
  const dispute = event.data.object as Stripe.Dispute;
  const stripe = stripeClient();
  if (!stripe) return { status: "ignored" as const, detail: "Need STRIPE_SECRET_KEY to link disputes to customers" };
  const chargeId = idOf(dispute.charge as string | Stripe.Charge);
  if (!chargeId) return { status: "ignored" as const, detail: "Dispute has no charge" };
  const charge = await stripe.charges.retrieve(chargeId, {}, stripeAccountOpts(conn.externalAccountId));
  const customerExt = idOf(charge.customer as string | Stripe.Customer | null);
  if (!customerExt) return { status: "ignored" as const, detail: "Charge has no customer" };
  const open = event.type === "charge.dispute.created";
  const r = await db.customer.updateMany({ where: { merchantId: conn.merchantId, provider: "stripe", externalId: customerExt }, data: { openDispute: open } });
  return { status: r.count ? ("processed" as const) : ("ignored" as const), detail: open ? `Dispute opened for ${customerExt}; recovery will hold` : `Dispute closed for ${customerExt}` };
}
