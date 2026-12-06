// Shared domain types. They mirror the data model in the product spec (§6).
// When the real API lands, these become the API contract.

import type { DeclineCategory, Decision, ReviewPolicy } from "@retryhawk/core";
export type { DeclineCategory, Decision, ReviewPolicy };

export type PaymentStatus = "active" | "recovered" | "lost" | "paused";
export type Channel = "retry" | "email" | "sms" | "whatsapp" | "in_app" | "organic" | "card_update";
export type StepType = "retry" | "email" | "sms" | "whatsapp" | "final";
export type ProviderId = "stripe" | "paddle" | "chargebee" | "recurly" | "braintree" | "paypal" | "lemonsqueezy";

export interface Customer {
  id: string;
  name: string;
  email: string;
  phone?: string;
  company?: string;
  country: string; // ISO-2
  locale: string;
  timezone: string;
  ltv: number; // minor units, USD
  tenureMonths?: number;
  priorFailures12m?: number;
  openDispute?: boolean;
  doNotContact?: boolean;
  consent?: { email: boolean; sms: boolean; whatsapp: boolean };
  /** When this customer's money usually arrives, learned from their payment history. */
  payday?: { summary: string; personal: boolean; strong: number; weak: number } | null;
}

export interface Card {
  brand: "visa" | "mastercard" | "amex" | "discover" | "rupay";
  last4: string;
  expMonth: number;
  expYear: number;
  funding?: "credit" | "debit" | "prepaid";
}

export type TimelineType =
  | "webhook"
  | "classified"
  | "scheduled"
  | "retry"
  | "email"
  | "sms"
  | "whatsapp"
  | "opened"
  | "clicked"
  | "card_updated"
  | "recovered"
  | "lost"
  | "paused"
  | "resumed"
  | "decision"
  | "review"
  | "note";

export interface TimelineEvent {
  id: string;
  at: string;
  type: TimelineType;
  title: string;
  detail?: string;
  result?: "success" | "failed" | "info" | "warning";
  actor?: string;
}

export interface ScheduledJob {
  id: string;
  runAt: string;
  type: StepType;
  label: string;
  status: "scheduled" | "done" | "cancelled" | "failed";
  stepId?: string;
  smart?: boolean;
  deferrals?: number;
  awaitingReview?: string; // review id
}

export interface FailedPayment {
  id: string;
  invoiceId: string;
  provider: ProviderId;
  customer: Customer;
  plan: string;
  amount: number; // minor units
  currency: string;
  declineCode: string;
  category: DeclineCategory;
  failedAt: string;
  status: PaymentStatus;
  recoveredAt?: string;
  recoveredAmount?: number;
  recoveredBy?: Channel;
  sequenceId: string;
  card: Card;
  attempts: number;
  messagesSent: number;
  events: TimelineEvent[];
  jobs: ScheduledJob[];
  networkAdvice?: string | null;
  amountChangedSinceFailure?: boolean;
  subscriptionStatus?: "active" | "past_due" | "canceled" | "cancel_at_period_end" | "paused";
  lastDecision?: Decision;
  pendingReviewId?: string;
}

export interface ReviewItem {
  id: string;
  paymentId: string;
  jobId?: string;
  createdAt: string;
  expiresAt: string;
  status: "pending" | "approved" | "rejected" | "expired";
  decision: Decision;
  customer: { name: string; email: string; company?: string; country: string };
  plan: string;
  amount: number;
  currency: string;
  amountUsd: number;
  declineCode: string;
  decidedAt?: string;
  decidedBy?: string;
  note?: string;
  resolution?: string;
}

export interface SequenceStep {
  id: string;
  day: number;
  type: StepType;
  label: string;
  templateId?: string;
  smart?: boolean; // payday / timezone aware
  onlyIf?: DeclineCategory[];
}

export interface Sequence {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  active: boolean;
  appliesTo: DeclineCategory[];
  minAmount?: number;
  steps: SequenceStep[];
  endAction: "cancel" | "unpaid" | "pause";
  stats: { enrolled: number; recovered: number; recoveredAmount: number };
  updatedAt: string;
}

export interface Template {
  id: string;
  name: string;
  channel: "email" | "sms" | "whatsapp";
  locale: string;
  subject?: string;
  preheader?: string;
  body: string;
  tone: "friendly" | "neutral" | "urgent";
  updatedAt: string;
  stats: { sent: number; openRate: number; clickRate: number; recoveryRate: number };
}

export interface ExpiringCard {
  id: string;
  customer: Customer;
  card: Card;
  mrr: number;
  currency: string;
  daysLeft: number;
  remindersSent: number[]; // 30/14/7
  status: "pending" | "reminded" | "updated";
  autoUpdaterEligible: boolean;
}

export interface Integration {
  id: string;
  name: string;
  category: "billing" | "messaging" | "alerts" | "crm" | "support" | "analytics" | "automation";
  status: "connected" | "available" | "coming_soon";
  description: string;
  region?: string;
  accent: string;
  account?: string;
  connectedAt?: string;
}

export interface WebhookEvent {
  id: string;
  provider: ProviderId;
  externalId: string;
  type: string;
  receivedAt: string;
  status: "processed" | "failed" | "duplicate" | "queued" | "ignored";
  latencyMs: number;
  paymentId?: string;
  payload: Record<string, unknown>;
}

export interface AuditLog {
  id: string;
  at: string;
  actor: string;
  action: string;
  entity: string;
  entityId: string;
  meta?: string;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: "owner" | "admin" | "viewer";
  twoFactor: boolean;
  lastActive: string;
  pending?: boolean;
}

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsed?: string;
  mode: "test" | "live";
}

export interface Settings {
  merchant: { name: string; country: string; currency: string; timezone: string; plan: "starter" | "growth" | "scale" | "performance" };
  branding: { brandName: string; primary: string; accent: string; supportEmail: string; logoText: string };
  sendingDomain: {
    domain: string;
    status: "verified" | "pending" | "unverified";
    records: { type: string; host: string; value: string; status: "verified" | "pending" }[];
  };
  retry: { mode: "own" | "messaging_only"; providerRetriesDetected: boolean; respectQuietHours: boolean; paydayAware: boolean };
  notifications: { slackChannel: string; weeklyReport: boolean; highValueThreshold: number; dailyDigest: boolean };
  team: TeamMember[];
  apiKeys: ApiKey[];
  testMode: boolean;
  onboarded: boolean;
  reviewPolicy: ReviewPolicy;
}

export interface OverviewData {
  range: string;
  kpis: {
    recovered: number;
    recoveredPrev: number;
    recoveryRate: number;
    recoveryRatePrev: number;
    activeCount: number;
    atRisk: number;
    avgDaysToRecover: number;
    preDunningSaves: number;
    roi: number;
  };
  series: { date: string; failed: number; recovered: number }[];
  byCategory: { category: DeclineCategory; failed: number; recovered: number }[];
  byChannel: { channel: Channel; amount: number; count: number }[];
  topCodes: { code: string; count: number; rate: number }[];
  activity: (TimelineEvent & { paymentId: string; customer: string; amount: number; currency: string })[];
  upcoming: (ScheduledJob & { paymentId: string; customer: string; amount: number; currency: string })[];
}
