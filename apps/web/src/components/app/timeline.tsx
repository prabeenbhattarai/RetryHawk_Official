"use client";

import {
  BadgeCheck, CalendarClock, CircleDollarSign, CreditCard, Eye, Mail, MessageCircle, MessageSquare, MousePointerClick, Pause, Play, RefreshCw, Scale, ScanSearch, StickyNote, UserCheck, Webhook, XCircle,
} from "lucide-react";
import type { ReactNode } from "react";
import type { StepType, TimelineEvent, TimelineType } from "@/lib/types";
import { cn } from "@/components/ui";
import { ago, dateTime } from "@/lib/format";

export const EVENT_ICON: Record<TimelineType, ReactNode> = {
  webhook: <Webhook />,
  classified: <ScanSearch />,
  scheduled: <CalendarClock />,
  retry: <RefreshCw />,
  email: <Mail />,
  sms: <MessageSquare />,
  whatsapp: <MessageCircle />,
  opened: <Eye />,
  clicked: <MousePointerClick />,
  card_updated: <CreditCard />,
  recovered: <CircleDollarSign />,
  lost: <XCircle />,
  paused: <Pause />,
  resumed: <Play />,
  decision: <Scale />,
  review: <UserCheck />,
  note: <StickyNote />,
};

export const STEP_ICON: Record<StepType, ReactNode> = {
  retry: <RefreshCw />,
  email: <Mail />,
  sms: <MessageSquare />,
  whatsapp: <MessageCircle />,
  final: <BadgeCheck />,
};

export const STEP_COLOR: Record<StepType, string> = {
  retry: "bg-amber-soft text-[#8a5a0c]",
  email: "bg-sky-soft text-[#1d6591]",
  sms: "bg-iris-soft text-[#323ba3]",
  whatsapp: "bg-mint text-forest",
  final: "bg-ember-soft text-[#9b2c1b]",
};

export function eventTone(e: Pick<TimelineEvent, "type" | "result">) {
  if (e.type === "recovered") return "bg-revive text-ink ring-revive/40";
  if (e.result === "success") return "bg-mint text-forest ring-mint";
  if (e.result === "failed") return "bg-ember-soft text-ember ring-ember-soft";
  if (e.result === "warning") return "bg-amber-soft text-amber ring-amber-soft";
  return "bg-paper-2 text-ink-2 ring-paper-2";
}

export function Timeline({ events, upcoming }: { events: TimelineEvent[]; upcoming?: { id: string; runAt: string; label: string; type: StepType }[] }) {
  return (
    <ol className="relative">
      {events.map((e, i) => (
        <li key={e.id} className="relative flex gap-3.5 pb-5 animate-fade-up" style={{ animationDelay: `${Math.min(i, 12) * 20}ms` }}>
          {(i < events.length - 1 || (upcoming && upcoming.length > 0)) && <span className="absolute top-8 bottom-0 left-[15px] w-px bg-line" />}
          <span className={cn("relative z-10 grid size-8 shrink-0 place-items-center rounded-full ring-4 [&_svg]:size-3.5", eventTone(e))}>{EVENT_ICON[e.type]}</span>
          <div className="min-w-0 flex-1 pt-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[13px] font-medium text-ink">{e.title}</span>
              {e.actor && <span className="text-[11px] text-faint">by {e.actor}</span>}
              <span className="ml-auto text-[11px] text-faint num" title={new Date(e.at).toLocaleString()}>
                {dateTime(e.at)}
              </span>
            </div>
            {e.detail && <p className="mt-0.5 text-xs text-muted">{e.detail}</p>}
          </div>
        </li>
      ))}
      {upcoming?.map((j, i) => (
        <li key={j.id} className="relative flex gap-3.5 pb-5 opacity-70">
          {i < upcoming.length - 1 && <span className="absolute top-8 bottom-0 left-[15px] w-px border-l border-dashed border-line-2" />}
          <span className="relative z-10 grid size-8 shrink-0 place-items-center rounded-full border border-dashed border-line-2 bg-surface text-muted [&_svg]:size-3.5">{STEP_ICON[j.type]}</span>
          <div className="min-w-0 flex-1 pt-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-[13px] font-medium text-ink-2">{j.label}</span>
              <span className="rounded bg-paper-2 px-1.5 text-[10px] font-medium text-muted">Scheduled</span>
              <span className="ml-auto text-[11px] text-faint num">{dateTime(j.runAt)} · {ago(j.runAt)}</span>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
