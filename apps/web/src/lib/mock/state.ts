import "server-only";
import type { AuditLog, ExpiringCard, FailedPayment, Integration, ReviewItem, Sequence, Settings, Template, WebhookEvent } from "../types";
import { uid } from "../core/engine";
import {
  FX, mulberry32, seedAudit, seedExpiring, seedIntegrations, seedPayments, seedSequences, seedSettings, seedTemplates, seedWebhooks,
} from "./seed";

// Shared in-memory state. Kept separate from store.ts and decisions.ts so
// neither has to import the other at module load time.

export interface DB {
  payments: FailedPayment[];
  sequences: Sequence[];
  templates: Template[];
  expiring: ExpiringCard[];
  integrations: Integration[];
  webhooks: WebhookEvent[];
  audit: AuditLog[];
  settings: Settings;
  reviews: ReviewItem[];
  reviewsSeeded?: boolean;
  session: { email: string; name: string } | null;
  rng: () => number;
}

const g = globalThis as unknown as { __retryhawk?: DB };

function seed(): DB {
  const now = Date.now();
  const rng = mulberry32(20261202);
  const sequences = seedSequences(now);
  const payments = seedPayments(rng, now, sequences);
  const db: DB = {
    payments,
    sequences,
    templates: seedTemplates(now),
    expiring: seedExpiring(rng, now),
    integrations: seedIntegrations(now),
    webhooks: seedWebhooks(payments, rng),
    audit: seedAudit(now),
    settings: seedSettings(now),
    reviews: [],
    session: { email: "founder@northwind.io", name: "Alex Rivera" },
    rng: mulberry32(now % 100000),
  };
  refreshSequenceStats(db);
  return db;
}

export function state(): DB {
  if (!g.__retryhawk) g.__retryhawk = seed();
  return g.__retryhawk;
}
export function resetState() {
  g.__retryhawk = seed();
}

export const toUsd = (minor: number, currency: string) => Math.round(minor * (FX[currency] ?? 1));

export function refreshSequenceStats(d: DB) {
  for (const s of d.sequences) {
    const ps = d.payments.filter((p) => p.sequenceId === s.id);
    s.stats = {
      enrolled: ps.length,
      recovered: ps.filter((p) => p.status === "recovered").length,
      recoveredAmount: ps.filter((p) => p.status === "recovered").reduce((a, p) => a + toUsd(p.amount, p.currency), 0),
    };
  }
}

export function audit(actor: string, action: string, entity: string, entityId: string, meta?: string) {
  state().audit.unshift({ id: uid("al"), at: new Date().toISOString(), actor, action, entity, entityId, meta });
}

