// RetryHawk pricing: one definition used by the engine, the billing pages, the
// balance summary and the docs, so the numbers can never disagree.
//
// Free: connect Stripe, import, plan, Live activity, practice mode, analytics.
// Paid: running recovery. Each plan includes monthly credits (spent only when
// recovery actually runs) and a small success fee on payments RetryHawk recovers.

import { approxUsd } from "./geo";

export type PlanId = "free" | "starter" | "growth" | "scale";

export interface Plan {
  id: PlanId;
  name: string;
  /** Monthly price in USD cents. */
  priceCents: number;
  /** Credits added each billing month. */
  credits: number;
  /** Recovery steps the engine runs per hour for this company. */
  stepsPerHour: number;
  /** Success fee on each payment RetryHawk recovers, in percent. */
  feePct: number;
  features: { sms: boolean; paydayLearning: boolean; reviewRules: boolean };
  blurb: string;
}

export const PLANS: Record<PlanId, Plan> = {
  free: { id: "free", name: "Free", priceCents: 0, credits: 0, stepsPerHour: 0, feePct: 0, features: { sms: false, paydayLearning: false, reviewRules: false }, blurb: "Connect Stripe, see your plan and analytics. Recovery doesn't run." },
  starter: { id: "starter", name: "Starter", priceCents: 2900, credits: 600, stepsPerHour: 5, feePct: 4, features: { sms: false, paydayLearning: false, reviewRules: false }, blurb: "For young subscription businesses: about 60 failed payments a month." },
  growth: { id: "growth", name: "Growth", priceCents: 7900, credits: 2500, stepsPerHour: 20, feePct: 2.5, features: { sms: true, paydayLearning: true, reviewRules: true }, blurb: "Smarter timing and more channels: about 250 failed payments a month." },
  scale: { id: "scale", name: "Scale", priceCents: 19900, credits: 8000, stepsPerHour: 60, feePct: 1.5, features: { sms: true, paydayLearning: true, reviewRules: true }, blurb: "High volume at the lowest fee: 800+ failed payments a month." },
};

export const PAID_PLANS: PlanId[] = ["starter", "growth", "scale"];

/** Credit pack sold on top of a plan. */
export const TOP_UP = { credits: 500, priceCents: 1500 };
/** Free trial on any paid plan. */
export const TRIAL = { days: 14, credits: 300 };
/** No success fee on the first $100 RetryHawk recovers for a company. */
export const FEE_WAIVER_USD_CENTS = 10_000;

/** What each kind of work costs. Planning and practice mode are always free. */
export const CREDIT_COST = {
  retry: 1,
  email: 1,
  sms: 4,
  whatsapp: 4,
  decision: 2,
  review: 3,
  payday: 2,
} as const;
export type CreditReason = keyof typeof CREDIT_COST;

export const CREDIT_LABEL: Record<CreditReason, string> = {
  retry: "Automatic retry",
  email: "Email reminder",
  sms: "SMS message",
  whatsapp: "WhatsApp message",
  decision: "Smart decision (plan changed)",
  review: "Owner review prepared",
  payday: "Payday learned from history",
};

export function planOf(id: string | null | undefined): Plan {
  return PLANS[(id as PlanId) in PLANS ? (id as PlanId) : "free"];
}

/** A subscription that lets recovery run. */
export function canRecover(status: string | null | undefined) {
  return status === "active" || status === "trialing";
}

/**
 * Success fee for one recovered payment, in USD cents.
 * `waiverLeft` is how much of the first-$100 waiver the company still has.
 */
export function successFee(amountMinor: number, currency: string, feePct: number, waiverLeft: number) {
  const usdCents = Math.round(approxUsd(amountMinor, currency) * 100);
  const waived = Math.min(usdCents, Math.max(0, waiverLeft));
  const feeCents = Math.round(((usdCents - waived) * feePct) / 100);
  return { usdCents, waived, feeCents, waiverLeftAfter: Math.max(0, waiverLeft - waived) };
}

/** Credits for a new billing month: the plan's credits plus at most one month of leftovers. */
export function monthlyCredits(plan: Plan, currentBalance: number) {
  const rollover = Math.max(0, Math.min(currentBalance, plan.credits));
  return { rollover, newBalance: plan.credits + rollover, expired: Math.max(0, currentBalance - rollover) };
}
