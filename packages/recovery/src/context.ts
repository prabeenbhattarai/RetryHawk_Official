import { approxUsd, timezoneForCountry, type DecisionContext, type StepKind, type PaydayProfile } from "@retryhawk/core";
import type { Connection, Customer, FailedPayment, Merchant } from "@retryhawk/db";
import { readPolicy, readSettings } from "./settings";

// Builds the decision engine's input from database rows. The worker will
// use the same function, so decisions are identical wherever they run.

export function decisionContextFrom(
  rows: { payment: FailedPayment; customer: Customer; merchant: Merchant; connection: Connection | null; endAction: "cancel" | "pause" | "unpaid"; retriesLast30d: number },
  step: { kind: StepKind; label: string; runAt: Date; source: "sequence" | "manual"; smart?: boolean },
  now: Date,
): DecisionContext {
  const { payment: p, customer: c, merchant: m } = rows;
  const settings = readSettings(m);
  const policy = readPolicy(m);
  // "Respect quiet hours" off: an empty quiet window means the engine never defers for night time.
  if (!settings.retry.respectQuietHours) policy.quietEndHour = policy.quietStartHour;
  // "Payday-aware retries" off: steps keep their planned time.
  if (!settings.retry.paydayAware) step = { ...step, smart: false };
  return {
    now,
    step,
    invoice: {
      status: p.status === "recovered" ? "paid" : "open",
      amount: p.amountMinor,
      currency: p.currency.toUpperCase(),
      amountUsd: approxUsd(p.amountMinor, p.currency),
      declineCode: p.declineCode,
      networkAdvice: p.networkAdvice,
      amountChangedSinceFailure: p.amountChangedSinceFailure,
      failedAt: p.failedAt,
    },
    subscription: { status: (p.subscriptionStatus as DecisionContext["subscription"]["status"]) ?? "past_due", endAction: rows.endAction },
    customer: {
      country: c.country ?? m.country,
      timezone: c.timezone ?? timezoneForCountry(c.country, m.timezone),
      paydayProfile: (c.paydayProfile as PaydayProfile | null) ?? null,
      ltvUsd: approxUsd(c.ltvMinor, p.currency),
      tenureMonths: c.tenureMonths,
      priorFailures12m: c.priorFailures12m,
      openDispute: c.openDispute,
      doNotContact: c.doNotContact,
      consent: { email: c.consentEmail && !!c.email, sms: c.consentSms && !!c.phone, whatsapp: c.consentWhatsapp && !!c.phone },
    },
    card: { brand: p.cardBrand ?? "unknown", funding: (p.cardFunding as "credit" | "debit" | "prepaid") ?? "credit", expMonth: p.cardExpMonth ?? 12, expYear: p.cardExpYear ?? 2099 },
    history: { retriesLast30d: rows.retriesLast30d, messagesSent: p.messagesSent },
    merchant: { retryMode: m.retryMode === "messaging_only" ? "messaging_only" : "own", providerRetriesEnabled: rows.connection?.providerRetriesEnabled ?? false, policy },
  };
}
