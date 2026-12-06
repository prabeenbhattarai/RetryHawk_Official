import "server-only";
import { cookies } from "next/headers";
import type Stripe from "stripe";
import { approxUsd, classifyDecline, type Decision, describePaydayProfile, type PaydayProfile } from "@retryhawk/core";
import { prisma, type Prisma } from "@retryhawk/db";
import { approveReview, manualAction, previewNextDecision, rejectReview, runNextStep, type ManualAction } from "@retryhawk/recovery";
import type { Card, Channel, Customer, DeclineCategory, FailedPayment, OverviewData, ReviewItem, ScheduledJob, TimelineEvent, WebhookEvent } from "@/lib/types";
import { ingestStripeEvent } from "./ingest-stripe";
import { HttpError, SESSION_COOKIE, requireMerchant, requireWriter } from "./session";
import { accountScope } from "./scope";

// Live data: the same API shapes as the demo store, read from Postgres and
// acted on through @retryhawk/recovery. Chosen per browser with the rh-data cookie.

/** Signed-in browsers always get their company's real data; the in-memory demo store only serves signed-out calls. */
export async function isLive() {
  return !!(await cookies()).get(SESSION_COOKIE)?.value;
}

/** Live data always belongs to the signed-in user's merchant. */
async function merchantId() {
  return (await requireMerchant()).merchant.id;
}

const DAY = 86_400_000;
export const usdCents = (minor: number, currency: string) => Math.round(approxUsd(minor, currency) * 100);

export const paymentInclude = {
  customer: true,
  sequence: true,
  jobs: { orderBy: { runAt: "asc" } },
  events: { orderBy: { at: "asc" } },
  reviews: { where: { status: "pending" } },
} satisfies Prisma.FailedPaymentInclude;
type Row = Prisma.FailedPaymentGetPayload<{ include: typeof paymentInclude }>;

function paydaySummary(p: PaydayProfile | null): Customer["payday"] {
  if (!p) return null;
  return { summary: describePaydayProfile(p), personal: p.weight >= 0.5, strong: p.strong, weak: p.weak };
}

function toCustomer(c: Row["customer"]): Customer {
  return {
    id: c.externalId,
    name: c.name ?? c.email ?? c.externalId,
    email: c.email ?? "",
    phone: c.phone ?? undefined,
    country: c.country ?? "US",
    locale: c.locale ?? "en",
    timezone: c.timezone ?? "UTC",
    ltv: c.ltvMinor,
    tenureMonths: c.tenureMonths,
    priorFailures12m: c.priorFailures12m,
    openDispute: c.openDispute,
    doNotContact: c.doNotContact,
    consent: { email: c.consentEmail, sms: c.consentSms, whatsapp: c.consentWhatsapp },
    payday: paydaySummary(c.paydayProfile as PaydayProfile | null),
  };
}

function toJob(j: Row["jobs"][number]): ScheduledJob {
  return { id: j.id, runAt: j.runAt.toISOString(), type: j.type, label: j.label, status: j.status === "running" ? "scheduled" : j.status, stepId: j.stepId ?? undefined, smart: j.smart, deferrals: j.deferrals, awaitingReview: j.awaitingReviewId ?? undefined };
}

function toEvent(e: Row["events"][number]): TimelineEvent {
  return { id: e.id, at: e.at.toISOString(), type: e.type as TimelineEvent["type"], title: e.title, detail: e.detail ?? undefined, result: (e.result as TimelineEvent["result"]) ?? "info", actor: e.actor ?? undefined };
}

export function toPayment(r: Row): FailedPayment {
  return {
    id: r.id,
    invoiceId: r.externalInvoiceId,
    provider: r.provider,
    customer: toCustomer(r.customer),
    plan: r.planName ?? "Subscription",
    amount: r.amountMinor,
    currency: r.currency,
    declineCode: r.declineCode,
    category: r.declineCategory as DeclineCategory,
    failedAt: r.failedAt.toISOString(),
    status: r.status,
    recoveredAt: r.recoveredAt?.toISOString(),
    recoveredAmount: r.recoveredAmountMinor ?? undefined,
    recoveredBy: (r.recoveredBy as FailedPayment["recoveredBy"]) ?? undefined,
    sequenceId: r.sequenceId ?? "",
    card: { brand: (r.cardBrand ?? "visa") as Card["brand"], last4: r.cardLast4 ?? "0000", expMonth: r.cardExpMonth ?? 1, expYear: r.cardExpYear ?? 2099, funding: (r.cardFunding as Card["funding"]) ?? undefined },
    attempts: r.attempts,
    messagesSent: r.messagesSent,
    events: r.events.map(toEvent),
    jobs: r.jobs.map(toJob),
    networkAdvice: r.networkAdvice,
    amountChangedSinceFailure: r.amountChangedSinceFailure,
    subscriptionStatus: r.subscriptionStatus as FailedPayment["subscriptionStatus"],
    lastDecision: (r.lastDecision as unknown as Decision) ?? undefined,
    pendingReviewId: r.reviews[0]?.id,
  };
}

type ReviewRow = Prisma.ReviewGetPayload<{ include: { failedPayment: { include: { customer: true } } } }>;
function toReview(r: ReviewRow): ReviewItem {
  const p = r.failedPayment;
  return {
    id: r.id,
    paymentId: r.failedPaymentId,
    jobId: r.jobId ?? undefined,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    status: r.status,
    decision: r.decision as unknown as Decision,
    customer: { name: p.customer.name ?? p.customer.email ?? p.customer.externalId, email: p.customer.email ?? "", country: p.customer.country ?? "US" },
    plan: p.planName ?? "Subscription",
    amount: p.amountMinor,
    currency: p.currency,
    amountUsd: approxUsd(p.amountMinor, p.currency),
    declineCode: p.declineCode,
    decidedAt: r.decidedAt?.toISOString(),
    decidedBy: r.decidedBy ?? undefined,
    note: r.note ?? undefined,
    resolution: r.resolution ?? undefined,
  };
}

/* --------------------------------- Payments --------------------------------- */

export async function livePayments(q: { status?: string; category?: string; search?: string; sort?: string }) {
  const sc = await accountScope();
  const where: Prisma.FailedPaymentWhereInput = { ...sc.payments };
  if (q.status && q.status !== "all") where.status = q.status as Row["status"];
  if (q.category && q.category !== "all") where.declineCategory = q.category as Row["declineCategory"];
  if (q.search) {
    const s = q.search;
    where.OR = [
      { externalInvoiceId: { contains: s, mode: "insensitive" } },
      { declineCode: { contains: s, mode: "insensitive" } },
      { customer: { OR: [{ name: { contains: s, mode: "insensitive" } }, { email: { contains: s, mode: "insensitive" } }] } },
    ];
  }
  const rows = await prisma().failedPayment.findMany({ where, include: paymentInclude, orderBy: { failedAt: "desc" }, take: 500 });
  const grouped = await prisma().failedPayment.groupBy({ by: ["status"], where: sc.payments, _count: true });
  const count = (s: string) => grouped.find((g) => g.status === s)?._count ?? 0;
  let items = rows.map((r) => {
    const p = toPayment(r);
    return { ...p, events: undefined, lastEvent: p.events[p.events.length - 1], nextJob: p.jobs.find((j) => j.status === "scheduled"), usd: usdCents(p.amount, p.currency) };
  });
  if (q.sort === "amount") items = items.sort((a, b) => b.usd - a.usd);
  return { counts: { all: grouped.reduce((a, g) => a + g._count, 0), active: count("active"), recovered: count("recovered"), lost: count("lost"), paused: count("paused") }, items };
}

async function loadRow(id: string) {
  const sc = await accountScope();
  return prisma().failedPayment.findFirst({ where: { id, ...sc.payments }, include: paymentInclude });
}

export async function livePayment(id: string) {
  const r = await loadRow(id);
  if (!r) return null;
  const p = toPayment(r);
  const pending = r.reviews[0] ? await prisma().review.findUnique({ where: { id: r.reviews[0].id }, include: { failedPayment: { include: { customer: true } } } }) : null;
  return {
    ...p,
    sequence: r.sequence ? { id: r.sequence.id, name: r.sequence.name, endAction: r.sequence.endAction } : null,
    decline: classifyDecline(p.declineCode),
    usd: usdCents(p.amount, p.currency),
    pendingReview: pending ? toReview(pending) : null,
  };
}

type DashboardAction = ManualAction | { action: "card_updated" } | { action: "retry_now"; outcome?: string } | { action: "run_next"; outcome?: string };

export async function liveAct(id: string, a: DashboardAction, actorName?: string) {
  await requireWriter();
  const actor = actorName ?? (await requireMerchant()).user.name;
  if (!(await loadRow(id))) throw new Error("Payment not found");
  let message: string;
  if (a.action === "card_updated") {
    // Simulator only: pretend the customer fixed their card and paid.
    message = await manualAction(id, { action: "mark_recovered" }, "Customer");
    await prisma().failedPayment.update({ where: { id }, data: { recoveredBy: "card_update" } });
    message = "Card updated and payment collected (simulated)";
  } else {
    message = await manualAction(id, { ...a } as ManualAction, actor);
  }
  return { message: humanize(message), payment: await livePayment(id) };
}

function humanize(m: string) {
  return m
    .replace(/^review requested: (.*)$/, "Held for your review: $1")
    .replace(/^sent (\w+) by (\w+)$/, (_, k: string, c: string) => `Sent ${k === "card_update_link" ? "a card update link" : k === "auth_link" ? "an authentication link" : k === "final" ? "the final notice" : "a reminder"} by ${c}`)
    .replace(/^deferred to (.*)$/, (_, t: string) => `Moved to ${new Date(t).toUTCString()} (customer's daytime)`)
    .replace(/^retry \(dry run\)$/, "Retry recorded (dry run, no charge was made)")
    .replace(/^ended: /, "Recovery ended. ");
}

export async function livePreview(id: string) {
  if (!(await loadRow(id))) throw new Error("Payment not found");
  return previewNextDecision(id);
}

/* --------------------------------- Overview --------------------------------- */

export async function liveOverview(range: string): Promise<OverviewData> {
  const sc = await accountScope();
  const mid = sc.merchantId;
  const db = prisma();
  const days = range === "7d" ? 7 : range === "90d" ? 90 : 30;
  const now = Date.now();
  const from = now - days * DAY;
  const prevFrom = from - days * DAY;
  const rows = await db.failedPayment.findMany({
    where: { ...sc.payments, OR: [{ failedAt: { gte: new Date(prevFrom) } }, { recoveredAt: { gte: new Date(prevFrom) } }, { status: { in: ["active", "paused"] } }] },
    select: { id: true, amountMinor: true, currency: true, status: true, failedAt: true, recoveredAt: true, recoveredBy: true, declineCode: true, declineCategory: true, customer: { select: { name: true, email: true } } },
  });
  const usd = (r: (typeof rows)[number]) => usdCents(r.amountMinor, r.currency);
  const sum = (xs: typeof rows) => xs.reduce((a, r) => a + usd(r), 0);
  const inR = (d: Date | null, a: number, b: number) => !!d && d.getTime() >= a && d.getTime() < b;
  const failedNow = rows.filter((r) => inR(r.failedAt, from, now));
  const failedPrev = rows.filter((r) => inR(r.failedAt, prevFrom, from));
  const recNow = rows.filter((r) => r.status === "recovered" && inR(r.recoveredAt, from, now));
  const recPrev = rows.filter((r) => r.status === "recovered" && inR(r.recoveredAt, prevFrom, from));
  const settled = (xs: typeof rows) => xs.filter((r) => r.status === "recovered" || r.status === "lost");
  const rate = (xs: typeof rows) => (xs.length ? sum(xs.filter((r) => r.status === "recovered")) / Math.max(1, sum(xs)) : 0);
  const active = rows.filter((r) => r.status === "active" || r.status === "paused");

  const bucket = days === 90 ? 3 : days === 30 ? 2 : 1;
  const series: OverviewData["series"] = [];
  for (let t = from; t < now; t += bucket * DAY) {
    const e = t + bucket * DAY;
    series.push({ date: new Date(t).toISOString().slice(0, 10), failed: sum(rows.filter((r) => inR(r.failedAt, t, e))) / 100, recovered: sum(rows.filter((r) => r.status === "recovered" && inR(r.recoveredAt, t, e))) / 100 });
  }
  const cats: DeclineCategory[] = ["SOFT", "HARD", "AUTH_REQUIRED", "FRAUD", "UNKNOWN"];
  const chans: Channel[] = ["retry", "email", "sms", "whatsapp", "card_update", "organic"];
  const codeMap = new Map<string, { count: number; rec: number }>();
  for (const r of failedNow) {
    const m = codeMap.get(r.declineCode) ?? { count: 0, rec: 0 };
    m.count++;
    if (r.status === "recovered") m.rec++;
    codeMap.set(r.declineCode, m);
  }
  const events = await db.paymentEvent.findMany({
    where: { failedPayment: sc.payments, type: { in: ["recovered", "retry", "email", "sms", "whatsapp", "clicked", "webhook", "lost", "review"] } },
    orderBy: { at: "desc" },
    take: 14,
    include: { failedPayment: { select: { id: true, amountMinor: true, currency: true, customer: { select: { name: true, email: true } } } } },
  });
  const upcoming = await db.scheduledJob.findMany({
    where: { status: "scheduled", awaitingReviewId: null, failedPayment: { ...sc.payments, status: "active" } },
    orderBy: { runAt: "asc" },
    take: 8,
    include: { failedPayment: { select: { id: true, amountMinor: true, currency: true, customer: { select: { name: true, email: true } } } } },
  });
  const merchant = await db.merchant.findUniqueOrThrow({ where: { id: mid } });
  const planCost = merchant.plan === "starter" ? 2900 : merchant.plan === "scale" ? 19900 : 7900;
  const recovered = sum(recNow);
  const name = (c: { name: string | null; email: string | null }) => c.name ?? c.email ?? "Customer";

  return {
    range,
    kpis: {
      recovered,
      recoveredPrev: sum(recPrev),
      recoveryRate: rate(settled(failedNow)),
      recoveryRatePrev: rate(settled(failedPrev)),
      activeCount: active.length,
      atRisk: sum(active),
      avgDaysToRecover: recNow.length ? recNow.reduce((a, r) => a + (r.recoveredAt!.getTime() - r.failedAt.getTime()) / DAY, 0) / recNow.length : 0,
      preDunningSaves: 0,
      roi: recovered / (planCost * (days / 30)),
    },
    series,
    byCategory: cats.map((c) => ({ category: c, failed: sum(failedNow.filter((r) => r.declineCategory === c)) / 100, recovered: sum(failedNow.filter((r) => r.declineCategory === c && r.status === "recovered")) / 100 })),
    byChannel: chans.map((c) => ({ channel: c, amount: sum(recNow.filter((r) => (r.recoveredBy ?? "organic") === c)) / 100, count: recNow.filter((r) => (r.recoveredBy ?? "organic") === c).length })).filter((c) => c.count > 0),
    topCodes: [...codeMap.entries()].map(([code, v]) => ({ code, count: v.count, rate: v.rec / v.count })).sort((a, b) => b.count - a.count).slice(0, 6),
    activity: events.map((e) => ({ ...toEvent(e), paymentId: e.failedPayment.id, customer: name(e.failedPayment.customer), amount: e.failedPayment.amountMinor, currency: e.failedPayment.currency })),
    upcoming: upcoming.map((j) => ({ ...toJob(j), paymentId: j.failedPayment.id, customer: name(j.failedPayment.customer), amount: j.failedPayment.amountMinor, currency: j.failedPayment.currency })),
  };
}

/* ---------------------------------- Reviews --------------------------------- */

export async function liveReviews(status: string) {
  const sc = await accountScope();
  const mid = sc.merchantId;
  const db = prisma();
  const mine = { merchantId: mid, failedPayment: { accountId: sc.accountId } };
  const grouped = await db.review.groupBy({ by: ["status"], where: mine, _count: true });
  const count = (s: string) => grouped.find((g) => g.status === s)?._count ?? 0;
  const where: Prisma.ReviewWhereInput = { ...mine, ...(status === "all" ? {} : { status: (status || "pending") as ReviewRow["status"] }) };
  const rows = await db.review.findMany({ where, include: { failedPayment: { include: { customer: true } } }, orderBy: status === "pending" ? { riskScore: "desc" } : { createdAt: "desc" }, take: 200 });
  return {
    counts: { pending: count("pending"), approved: count("approved"), rejected: count("rejected"), expired: count("expired"), all: grouped.reduce((a, g) => a + g._count, 0) },
    items: rows.map(toReview),
  };
}

export async function liveReviewAct(id: string, body: { action: "approve" | "reject"; alternative?: number; note?: string }) {
  await requireWriter();
  const actor = (await requireMerchant()).user.name;
  const sc = await accountScope();
  const r = await prisma().review.findFirst({ where: { id, merchantId: sc.merchantId, failedPayment: { accountId: sc.accountId } } });
  if (!r) throw new Error("Review not found");
  const message = body.action === "approve" ? await approveReview(id, actor, body.note) : await rejectReview(id, actor, body.alternative, body.note);
  const review = await prisma().review.findUniqueOrThrow({ where: { id }, include: { failedPayment: { include: { customer: true } } } });
  return { message: humanize(message), review: toReview(review), payment: await livePayment(r.failedPaymentId) };
}

/* --------------------------------- Webhooks --------------------------------- */

export async function liveWebhooks(): Promise<WebhookEvent[]> {
  const sc = await accountScope();
  const rows = await prisma().webhookEvent.findMany({ where: { merchantId: sc.merchantId, accountId: sc.accountId }, orderBy: { receivedAt: "desc" }, take: 200 });
  return rows.map((w) => ({
    id: w.id,
    provider: w.provider,
    externalId: w.externalEventId,
    type: w.type,
    receivedAt: w.receivedAt.toISOString(),
    status: w.status === "received" ? "queued" : w.status,
    latencyMs: w.processedAt ? Math.max(1, w.processedAt.getTime() - w.receivedAt.getTime()) : 0,
    payload: { ...(w.payload as Record<string, unknown>), ...(w.error ? { retryhawk_note: w.error } : {}) },
  }));
}

export async function liveReplay(id: string): Promise<WebhookEvent> {
  await requireWriter();
  const sc = await accountScope();
  const w = await prisma().webhookEvent.findFirstOrThrow({ where: { id, merchantId: sc.merchantId, accountId: sc.accountId } });
  const r = await ingestStripeEvent(w.payload as unknown as Stripe.Event);
  return { id: `${w.id}_replay`, provider: w.provider, externalId: w.externalEventId, type: w.type, receivedAt: new Date().toISOString(), status: r.status === "duplicate" ? "duplicate" : r.status === "failed" ? "failed" : "processed", latencyMs: 1, payload: { result: r.detail } };
}

/* --------------------------------- Simulate --------------------------------- */

/** Feed a realistic Stripe event straight into the ingest pipeline (test mode only). */
export async function liveSimulate(input: { declineCode: string; amount: number; currency: string; customerName?: string; email?: string }) {
  await requireWriter();
  if (process.env.STRIPE_SECRET_KEY?.trim().startsWith("sk_live_")) {
    throw new HttpError("Simulation is turned off with live Stripe keys, so test data never mixes with real customers.", 403);
  }
  const rand = () => Math.random().toString(36).slice(2, 10);
  const name = input.customerName || "Sam Taylor";
  const email = input.email || `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`;
  const currency = (input.currency || "USD").toLowerCase();
  const eventId = `evt_sim_${rand()}`;
  const started = Date.now();
  const event = {
    id: eventId, object: "event", type: "invoice.payment_failed", created: Math.floor(Date.now() / 1000), livemode: false,
    data: {
      object: {
        id: `in_sim_${rand()}`, object: "invoice", customer: `cus_sim_${rand()}`, customer_email: email, customer_name: name,
        customer_address: { country: currency === "aud" ? "AU" : currency === "gbp" ? "GB" : currency === "eur" ? "DE" : currency === "inr" ? "IN" : currency === "cad" ? "CA" : "US" },
        amount_due: Math.round(input.amount * 100), amount_paid: 0, currency, attempt_count: 1, status: "open",
        parent: { type: "subscription_details", subscription_details: { subscription: `sub_sim_${rand()}` } },
        lines: { data: [{ description: input.amount >= 300 ? "Business plan (monthly)" : input.amount >= 100 ? "Team plan (monthly)" : "Pro plan (monthly)" }] },
        last_finalization_error: { code: "card_declined", decline_code: input.declineCode },
      },
    },
  } as unknown as Stripe.Event;
  // Simulated events belong to the connected account, like real ones.
  const conn = await prisma().connection.findFirst({ where: { merchantId: await merchantId(), provider: "stripe", status: "active" }, orderBy: { connectedAt: "desc" } });
  if (!conn) throw new HttpError("Connect Stripe before simulating a failure.", 400);
  if (conn.externalAccountId !== "self") (event as { account?: string }).account = conn.externalAccountId;
  const r = await ingestStripeEvent(event);
  if (!r.paymentId) throw new Error(r.detail);
  const payment = await livePayment(r.paymentId);
  const seq = payment?.sequence;
  return {
    payment,
    eventId,
    latency: Date.now() - started,
    sequence: { id: seq?.id ?? "", name: seq?.name ?? "No sequence", steps: [] },
    decline: classifyDecline(input.declineCode),
    duplicateIgnored: false,
  };
}

/** Used by the simulator's "Run next step" in live mode. */
export async function liveRunNext(id: string) {
  await requireWriter();
  if (!(await loadRow(id))) throw new HttpError("Payment not found", 404);
  const outcome = await runNextStep(id, { asOf: new Date() });
  return { message: humanize(outcome), payment: await livePayment(id) };
}
