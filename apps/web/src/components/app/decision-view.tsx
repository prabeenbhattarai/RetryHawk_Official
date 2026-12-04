"use client";

import { AlertTriangle, Ban, CalendarClock, CheckCircle2, CircleDashed, CreditCard, KeyRound, Mail, PauseCircle, RefreshCw, SkipForward, StopCircle, XCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { ActionKind, AgentMessage, AgentName, Decision } from "@retryhawk/core";
import { cn } from "@/lib/cn";
import { Badge, Button, Textarea } from "@/components/ui";

export const ACTION_META: Record<ActionKind, { label: string; icon: ReactNode; tone: string }> = {
  retry: { label: "Retry the charge", icon: <RefreshCw />, tone: "bg-amber-soft text-[#8a5a0c]" },
  message: { label: "Send a reminder", icon: <Mail />, tone: "bg-sky-soft text-[#1d6591]" },
  card_update_link: { label: "Ask for a new card", icon: <CreditCard />, tone: "bg-iris-soft text-[#323ba3]" },
  auth_link: { label: "Send authentication link", icon: <KeyRound />, tone: "bg-iris-soft text-[#323ba3]" },
  defer: { label: "Reschedule", icon: <CalendarClock />, tone: "bg-paper-2 text-ink-2" },
  skip_step: { label: "Skip this step", icon: <SkipForward />, tone: "bg-paper-2 text-ink-2" },
  hold: { label: "Hold the payment", icon: <PauseCircle />, tone: "bg-ember-soft text-[#9b2c1b]" },
  end_sequence: { label: "End recovery", icon: <StopCircle />, tone: "bg-ember-soft text-[#9b2c1b]" },
  stop: { label: "Nothing to do", icon: <Ban />, tone: "bg-mint text-forest" },
};

const LEVEL_COLOR = { low: "#2f7a51", medium: "#d9931f", high: "#e2553f", critical: "#b3261e" } as const;

export function RiskMeter({ score, level, size = 64 }: { score: number; level: Decision["risk"]["level"]; size?: number }) {
  const r = (size - 8) / 2;
  const c = Math.PI * r; // half circle
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size / 2 + 12 }}>
      <svg width={size} height={size / 2 + 4} className="absolute top-0 overflow-visible">
        <path d={`M4,${size / 2} A${r},${r} 0 0 1 ${size - 4},${size / 2}`} fill="none" stroke="currentColor" strokeOpacity=".1" strokeWidth="7" strokeLinecap="round" />
        <path
          d={`M4,${size / 2} A${r},${r} 0 0 1 ${size - 4},${size / 2}`}
          fill="none"
          stroke={LEVEL_COLOR[level]}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - score / 100)}
          style={{ transition: "stroke-dashoffset .8s ease" }}
        />
      </svg>
      <div className="absolute bottom-0 text-center leading-none">
        <div className="text-[15px] font-bold num">{score}</div>
      </div>
    </div>
  );
}

export function LevelBadge({ level }: { level: Decision["risk"]["level"] }) {
  const tone = level === "low" ? "green" : level === "medium" ? "amber" : "red";
  return (
    <Badge tone={tone} dot>
      {level[0].toUpperCase() + level.slice(1)} risk
    </Badge>
  );
}

export function ActionPill({ action, className }: { action: ActionKind; className?: string }) {
  const m = ACTION_META[action];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold [&_svg]:size-3.5", m.tone, className)}>
      {m.icon}
      {m.label}
    </span>
  );
}

const CHECK_ICON = {
  pass: <CheckCircle2 className="size-4 text-forest" />,
  warn: <AlertTriangle className="size-4 text-amber" />,
  fail: <XCircle className="size-4 text-ember" />,
  skip: <CircleDashed className="size-4 text-faint" />,
};

export function ChecksList({ checks, compact }: { checks: Decision["checks"]; compact?: boolean }) {
  return (
    <ul className={cn("divide-y divide-line", compact ? "text-xs" : "text-[13px]")}>
      {checks.map((c) => (
        <li key={c.id + c.label} className="flex gap-2.5 py-2">
          <span className="mt-0.5 shrink-0">{CHECK_ICON[c.status]}</span>
          <div className="min-w-0">
            <div className="font-medium">{c.label}</div>
            <div className="text-muted">{c.detail}</div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function RiskFactors({ decision }: { decision: Decision }) {
  if (!decision.risk.factors.length) return <p className="text-xs text-muted">No risk factors.</p>;
  return (
    <ul className="space-y-1.5">
      {decision.risk.factors.map((f) => (
        <li key={f.label} className="flex items-center gap-2 text-xs">
          <span className="h-1.5 rounded-full bg-ember/70" style={{ width: Math.max(6, f.points * 1.4) }} />
          <span className="flex-1 text-ink-2">{f.label}</span>
          <span className="font-semibold num">+{f.points}</span>
        </li>
      ))}
    </ul>
  );
}

/** Approve / choose alternative / note. Shared by the review queue and the payment page. */
export function ReviewActions({
  decision, busy, onApprove, onReject, compact,
}: {
  decision: Decision;
  busy?: "approve" | "reject" | null;
  onApprove: (note?: string) => void;
  onReject: (alternative: number, note?: string) => void;
  compact?: boolean;
}) {
  const [alt, setAlt] = useState(Math.max(0, decision.alternatives.findIndex((a) => a.safe)));
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  return (
    <div className="space-y-3">
      {decision.alternatives.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs font-semibold text-muted">Or do this instead</div>
          <div className="space-y-1.5">
            {decision.alternatives.map((a, i) => (
              <label key={a.label} className={cn("flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-[13px] transition", alt === i ? "border-ink bg-paper" : "border-line hover:border-line-2")}>
                <input type="radio" name={`alt-${decision.decidedAt}`} className="accent-forest" checked={alt === i} onChange={() => setAlt(i)} />
                <span className="flex-1">{a.label}</span>
                {!a.safe && <Badge tone="red">Not reversible</Badge>}
              </label>
            ))}
          </div>
        </div>
      )}
      {showNote ? (
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why? This note is saved to the audit log." className="text-[13px]" autoFocus />
      ) : (
        <button type="button" onClick={() => setShowNote(true)} className="cursor-pointer text-xs font-medium text-muted hover:text-ink">
          + Add a note
        </button>
      )}
      <div className={cn("flex gap-2", compact && "flex-col")}>
        <Button className="flex-1" loading={busy === "approve"} disabled={!!busy} onClick={() => onApprove(note || undefined)} icon={<CheckCircle2 className="size-4" />}>
          {decision.approveLabel}
        </Button>
        {decision.alternatives.length > 0 && (
          <Button variant="secondary" className="flex-1" loading={busy === "reject"} disabled={!!busy} onClick={() => onReject(alt, note || undefined)}>
            Use the option above
          </Button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------ Agent council ------------------------------ */


const AGENTS: Record<AgentName, { initials: string; color: string; role: string }> = {
  Chair: { initials: "Ch", color: "#13150f", role: "Makes the final call" },
  Ledger: { initials: "Le", color: "#2f7a51", role: "Is there money to collect?" },
  Guardian: { initials: "Gu", color: "#e2553f", role: "Safety and the rules" },
  Analyst: { initials: "An", color: "#5560d8", role: "Reads the decline" },
  Messenger: { initials: "Me", color: "#2f8fc7", role: "Channels and consent" },
  Timekeeper: { initials: "Ti", color: "#d9931f", role: "Paydays and quiet hours" },
  "Risk officer": { initials: "Ri", color: "#9b4bb8", role: "Risk and owner approval" },
};

const KIND_LABEL: Record<AgentMessage["kind"], { label: string; tone: string } | null> = {
  finding: null,
  proposal: { label: "Proposes", tone: "bg-mint text-forest" },
  veto: { label: "Veto", tone: "bg-ember-soft text-[#9b2c1b]" },
  handoff: { label: "Hands off", tone: "bg-iris-soft text-[#323ba3]" },
  request: { label: "Asks you", tone: "bg-amber-soft text-[#8a5a0c]" },
  decision: { label: "Decision", tone: "bg-ink text-paper" },
};

export function AgentAvatar({ name, size = 28 }: { name: AgentName; size?: number }) {
  const a = AGENTS[name];
  return (
    <span title={`${name}: ${a.role}`} className="inline-grid shrink-0 place-items-center rounded-full font-bold text-white" style={{ width: size, height: size, background: a.color, fontSize: size * 0.36 }}>
      {a.initials}
    </span>
  );
}

/** The council's discussion as a conversation. */
export function AgentDiscussion({ transcript, compact }: { transcript?: AgentMessage[]; compact?: boolean }) {
  if (!transcript?.length) return <p className="text-xs text-muted">No discussion recorded for this decision.</p>;
  const speakers = [...new Set(transcript.map((m) => m.from))];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {speakers.map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface py-0.5 pr-2.5 pl-0.5 text-[11px] font-medium">
            <AgentAvatar name={s} size={18} /> {s}
          </span>
        ))}
      </div>
      <ol className={cn("space-y-2.5", compact && "space-y-2")}>
        {transcript.map((m, i) => {
          const k = KIND_LABEL[m.kind];
          const isDecision = m.kind === "decision";
          return (
            <li key={i} className="flex gap-2.5">
              <AgentAvatar name={m.from} size={compact ? 22 : 26} />
              <div className={cn("min-w-0 flex-1 rounded-2xl rounded-tl-sm border px-3 py-2", isDecision ? "border-ink bg-ink text-paper" : "border-line bg-surface")}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                  <span className="font-semibold">{m.from}</span>
                  {m.to !== "all" && <span className={isDecision ? "opacity-60" : "text-faint"}>to {m.to === "owner" ? "you" : m.to}</span>}
                  {k && !isDecision && <span className={cn("rounded-full px-1.5 py-px text-[10px] font-semibold", k.tone)}>{k.label}</span>}
                </div>
                <p className={cn("mt-0.5 leading-snug", compact ? "text-xs" : "text-[13px]", isDecision ? "" : "text-ink-2")}>{m.text}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
