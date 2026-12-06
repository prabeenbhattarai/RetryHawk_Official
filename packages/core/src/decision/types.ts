import type { PaydayProfile } from "./payday-profile";
import type { DeclineCategory } from "../declines";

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
    /** Learned from this customer's own payment history; null until there's enough of it. */
    paydayProfile?: PaydayProfile | null;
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

/** The specialist agents that decide together (see decide.ts). */
export type AgentName = "Ledger" | "Guardian" | "Analyst" | "Messenger" | "Timekeeper" | "Risk officer" | "Chair";

/** One message on the council's shared board. */
export interface AgentMessage {
  from: AgentName;
  to: AgentName | "all" | "owner";
  /** finding: an observation. proposal: a suggested action. veto: blocks another agent's proposal.
   *  handoff: asks another agent to take over. request: asks the owner. decision: the Chair's final call. */
  kind: "finding" | "proposal" | "veto" | "handoff" | "request" | "decision";
  text: string;
}

export interface Check {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail" | "skip";
  detail: string;
  /** Which agent ran this check */
  agent?: AgentName;
}

export interface RiskFactor {
  label: string;
  points: number;
  agent?: AgentName;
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
  /** The agent whose proposal won */
  decidedBy?: AgentName;
  /** The council's discussion, in order */
  transcript?: AgentMessage[];
}
