import { classifyDecline } from "./declines";
import { atLocalHourInZone, snapToPayday } from "./planner-time";
import type { StepKind } from "./decision/types";

// Turns a sequence definition into concrete scheduled steps for one failed
// payment. The decision engine still checks each step again when it runs.

export interface PlanStep {
  id: string;
  day: number;
  type: Exclude<StepKind, "end">;
  label: string;
  templateId?: string;
  smart?: boolean;
  onlyIf?: string[];
}

export interface PlannedJob {
  stepId: string;
  type: PlanStep["type"];
  label: string;
  runAt: Date;
  smart?: boolean;
  templateId?: string;
}

const DAY = 86_400_000;

export function buildPlan(input: { failedAt: Date; declineCode: string; timezone: string }, steps: PlanStep[]): PlannedJob[] {
  const info = classifyDecline(input.declineCode);
  const jobs: PlannedJob[] = [];
  for (const step of steps) {
    if (step.onlyIf && !step.onlyIf.includes(info.category)) continue;
    if (step.type === "retry" && !info.retry) continue; // hard, fraud and 3DS declines are never blind-retried
    let runAt: Date;
    if (step.day === 0) {
      runAt = new Date(input.failedAt.getTime() + 60_000);
    } else {
      runAt = new Date(input.failedAt.getTime() + step.day * DAY);
      if (step.smart && step.type === "retry" && input.declineCode === "insufficient_funds") runAt = snapToPayday(runAt);
      runAt = atLocalHourInZone(runAt, input.timezone, step.type === "retry" ? 9 : 10);
      if (runAt.getTime() <= input.failedAt.getTime()) runAt = new Date(input.failedAt.getTime() + step.day * DAY);
    }
    jobs.push({ stepId: step.id, type: step.type, label: step.label, runAt, smart: step.smart, templateId: step.templateId });
  }
  return jobs.sort((a, b) => a.runAt.getTime() - b.runAt.getTime());
}

/** The default 21-day sequence (spec section 3.2). Merchants can edit their copy. */
export const DEFAULT_SEQUENCE_STEPS: PlanStep[] = [
  { id: "s1", day: 0, type: "email", label: "Friendly heads-up", templateId: "tpl_failed_friendly" },
  { id: "s2", day: 2, type: "retry", label: "Smart retry #1", smart: true },
  { id: "s3", day: 3, type: "email", label: "Second reminder", templateId: "tpl_second" },
  { id: "s4", day: 6, type: "retry", label: "Smart retry #2 (payday-aware)", smart: true },
  { id: "s5", day: 7, type: "email", label: "Update your card", templateId: "tpl_update" },
  { id: "s6", day: 7, type: "sms", label: "SMS nudge", templateId: "tpl_sms" },
  { id: "s7", day: 12, type: "retry", label: "Smart retry #3", smart: true },
  { id: "s8", day: 14, type: "final", label: "Final notice before access pauses", templateId: "tpl_final" },
  { id: "s9", day: 21, type: "retry", label: "Final retry", smart: true },
];

export interface SequenceRule {
  id: string;
  active: boolean;
  isDefault: boolean;
  appliesTo: string[];
  minAmountUsd?: number | null;
}

/**
 * Route a failed payment to a sequence: high-value sequences first, then
 * the first active sequence for this decline group, then the default.
 */
export function pickSequence<T extends SequenceRule>(sequences: T[], category: string, amountUsd: number): T | undefined {
  const active = sequences.filter((s) => s.active);
  return (
    active.find((s) => s.minAmountUsd != null && amountUsd >= s.minAmountUsd && s.appliesTo.includes(category)) ??
    active.find((s) => s.minAmountUsd == null && s.appliesTo.includes(category)) ??
    sequences.find((s) => s.isDefault)
  );
}

export const CARD_UPDATE_SEQUENCE_STEPS: PlanStep[] = [
  { id: "h1", day: 0, type: "email", label: "Your card needs updating", templateId: "tpl_update" },
  { id: "h2", day: 1, type: "sms", label: "SMS with secure link", templateId: "tpl_sms" },
  { id: "h3", day: 3, type: "email", label: "Second reminder", templateId: "tpl_second" },
  { id: "h4", day: 6, type: "whatsapp", label: "WhatsApp reminder", templateId: "tpl_whatsapp" },
  { id: "h5", day: 10, type: "email", label: "Update your card", templateId: "tpl_update" },
  { id: "h6", day: 14, type: "final", label: "Final notice", templateId: "tpl_final" },
];

export const SCA_SEQUENCE_STEPS: PlanStep[] = [
  { id: "a1", day: 0, type: "email", label: "Confirm your payment", templateId: "tpl_sca" },
  { id: "a2", day: 2, type: "sms", label: "SMS authentication link", templateId: "tpl_sms" },
  { id: "a3", day: 4, type: "email", label: "Reminder to authenticate", templateId: "tpl_sca" },
  { id: "a4", day: 9, type: "final", label: "Final notice", templateId: "tpl_final" },
];
