import type { DeclineCategory } from "../../types";

// Everything the decision engine needs to know, gathered before any action.
// Provider-agnostic: connectors map their data into this shape.

export type StepKind = "retry" | "email" | "sms" | "whatsapp" | "final" | "end";
export type Channel = "email" | "sms" | "whatsapp";

export interface ReviewPolicy {
  /** Retrying or ending an invoice at or above this needs the owner (USD). */
  highValueUsd: number;
  /** Customers worth at least this much lifetime need the owner before we cancel them (USD). */
  ltvProtectUsd: number;
  /** Our own retry cap per card, kept below the network limits. */
  maxRetries30d: number;
  /** Stop messaging after this many reminders for one invoice. */
  maxMessages: number;
  quietStartHour: number;
  quietEndHour: number;
  /** Decisions with lower confidence go to the owner. */
  minConfidence: number;
  /** Risk level from which the owner must approve. */
  approvalFromRisk: "medium" | "high" | "critical";
  requireApprovalToCancel: boolean;
  requireApprovalOnDispute: boolean;
  /** How long a review can wait before the safest fallback is applied. */
  reviewTimeoutHours: number;
}

export const DEFAULT_POLICY: ReviewPolicy = {
  highValueUsd: 300,
  ltvProtectUsd: 2000,
  maxRetries30d: 8,
  maxMessages: 6,
  quietStartHour: 21,
  quietEndHour: 8,
  minConfidence: 0.6,
  approvalFromRisk: "high",
  requireApprovalToCancel: true,
  requireApprovalOnDispute: true,
  reviewTimeoutHours: 48,
};

export interface DecisionContext {
  now: Date;
  step: { kind: StepKind; label: string; runAt: Date; source: "sequence" | "manual"; smart?: boolean };
  invoice: {
    status: "open" | "paid" | "void" | "uncollectible";
    amount: number; // minor units
    currency: string;
    amountUsd: number; // major units
    declineCode: string;
    networkAdvice?: string | null;
    amountChangedSinceFailure?: boolean;
    failedAt: Date;
  };
  subscription: { status: "active" | "past_due" | "canceled" | "cancel_at_period_end" | "paused"; endAction: "cancel" | "pause" | "unpaid" };
  customer: {
    country: string;
    timezone: string;
    ltvUsd: number;
    tenureMonths: number;
    priorFailures12m: number;
    openDispute: boolean;
    doNotContact: boolean;
    consent: { email: boolean; sms: boolean; whatsapp: boolean };
  };
  card: { brand: string; funding: "credit" | "debit" | "prepaid"; expMonth: number; expYear: number };
  history: { retriesLast30d: number; messagesSent: number };
  merchant: { retryMode: "own" | "messaging_only"; providerRetriesEnabled: boolean; policy: ReviewPolicy };
}

export type ActionKind =
  | "retry" // charge the card again
  | "message" // reminder with update link
  | "card_update_link" // message focused on adding a new card
  | "auth_link" // 3DS / SCA / e-mandate authentication link
  | "defer" // same step, later time
  | "skip_step" // drop this step, continue with the sequence
  | "hold" // pause everything until a person looks
  | "end_sequence" // apply the merchant's end action
  | "stop"; // nothing to do, invoice already resolved

export interface Check {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail" | "skip";
  detail: string;
}

export interface RiskFactor {
  label: string;
  points: number;
}

export interface Alternative {
  action: ActionKind;
  channel?: Channel;
  label: string;
  /** Safe alternatives can be applied automatically when a review times out. */
  safe: boolean;
  deferHours?: number;
  endAction?: "cancel" | "pause" | "unpaid";
}

export interface Decision {
  version: string;
  decidedAt: string;
  proposed: { kind: StepKind; label: string; source: "sequence" | "manual" };
  action: ActionKind;
  channel?: Channel;
  runAt: string;
  endAction?: "cancel" | "pause" | "unpaid";
  summary: string;
  category: DeclineCategory;
  checks: Check[];
  risk: { score: number; level: "low" | "medium" | "high" | "critical"; factors: RiskFactor[] };
  confidence: number;
  requiresApproval: boolean;
  approvalReasons: string[];
  alternatives: Alternative[];
  /** Button text for the owner, e.g. "Approve retry of $399". */
  approveLabel: string;
}
