"use client";

import { ArrowDownRight, ArrowUpRight, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import type { DeclineCategory, PaymentStatus } from "@/lib/types";
import { CATEGORY_META } from "@retryhawk/core";
import { initials } from "@/lib/format";
import { cn } from "@/lib/cn";

export { cn };

/* --------------------------------- Button --------------------------------- */
type BtnVariant = "primary" | "revive" | "secondary" | "ghost" | "danger" | "dark";
const BTN: Record<BtnVariant, string> = {
  primary: "bg-ink text-paper hover:bg-ink-2 shadow-[inset_0_1px_0_rgba(255,255,255,.12)]",
  revive: "bg-revive text-ink hover:bg-revive-2 shadow-[inset_0_-1px_0_rgba(0,0,0,.08)]",
  secondary: "bg-surface text-ink border border-line hover:border-line-2 hover:bg-paper/60 shadow-card",
  ghost: "text-ink-2 hover:bg-ink/[.05]",
  danger: "bg-surface text-ember border border-line hover:bg-ember-soft hover:border-ember/30",
  dark: "bg-white/10 text-white hover:bg-white/15 border border-white/10",
};
/**
 * When onClick returns a promise (anything that waits on the server), the button shows a
 * spinner and stays disabled until it settles, so every action gives feedback and can't
 * be double-submitted. `loading` still works for state the caller tracks itself.
 */
export function Button({
  variant = "primary", size = "md", loading, icon, className, children, onClick, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "xs" | "sm" | "md" | "lg"; loading?: boolean; icon?: ReactNode }) {
  const [pending, setPending] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const busy = loading || pending;
  const handleClick = onClick
    ? (e: React.MouseEvent<HTMLButtonElement>) => {
        const r: unknown = onClick(e);
        if (r && typeof (r as Promise<unknown>).then === "function") {
          setPending(true);
          (r as Promise<unknown>)
            .catch((err) => console.error(err)) // the handler shows its own error message
            .finally(() => alive.current && setPending(false));
        }
      }
    : undefined;
  return (
    <button
      {...rest}
      onClick={handleClick}
      aria-busy={busy || undefined}
      disabled={rest.disabled || busy}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-all active:translate-y-px disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-revive focus-visible:ring-offset-2 focus-visible:ring-offset-paper cursor-pointer",
        size === "xs" && "h-7 px-2 text-xs",
        size === "sm" && "h-8 px-3 text-[13px]",
        size === "md" && "h-9 px-3.5 text-sm",
        size === "lg" && "h-11 px-5 text-[15px]",
        BTN[variant],
        className,
      )}
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

/* ---------------------------------- Card ---------------------------------- */
export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cn("rounded-2xl border border-line bg-surface shadow-card", className)}>
      {children}
    </div>
  );
}
export function CardHeader({ title, subtitle, action, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-5 pt-4 pb-3", className)}>
      <div className="min-w-0">
        <h3 className="text-[13px] font-semibold tracking-tight text-ink">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* --------------------------------- Badges --------------------------------- */
type Tone = "neutral" | "green" | "red" | "amber" | "iris" | "sky" | "dark" | "lime";
const TONE: Record<Tone, string> = {
  neutral: "bg-paper-2 text-ink-2",
  green: "bg-mint text-forest",
  red: "bg-ember-soft text-[#9b2c1b]",
  amber: "bg-amber-soft text-[#8a5a0c]",
  iris: "bg-iris-soft text-[#323ba3]",
  sky: "bg-sky-soft text-[#1d6591]",
  dark: "bg-night text-white",
  lime: "bg-revive text-ink",
};
export function Badge({ tone = "neutral", children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap", TONE[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current opacity-80" />}
      {children}
    </span>
  );
}

const STATUS: Record<PaymentStatus, { tone: Tone; label: string }> = {
  active: { tone: "amber", label: "In recovery" },
  recovered: { tone: "green", label: "Recovered" },
  lost: { tone: "red", label: "Lost" },
  paused: { tone: "neutral", label: "Paused" },
};
export function StatusPill({ status }: { status: PaymentStatus }) {
  const s = STATUS[status];
  return (
    <Badge tone={s.tone} dot>
      {s.label}
    </Badge>
  );
}
export function CategoryBadge({ category, className }: { category: DeclineCategory; className?: string }) {
  const m = CATEGORY_META[category];
  return <span className={cn("inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium", m.tone, className)}>{m.short}</span>;
}

/* --------------------------------- Inputs --------------------------------- */
const field = "w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-faint shadow-card transition focus:outline-none focus:border-ink/40 focus:ring-4 focus:ring-revive/40";
export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cn(field, "h-9", className)} />;
}
export function Textarea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: React.Ref<HTMLTextAreaElement> }) {
  return <textarea {...p} className={cn(field, "py-2 leading-relaxed", className)} />;
}
export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...p} className={cn(field, "h-9 appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%236b6f64%22 stroke-width=%222%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[length:14px] bg-[right_10px_center] bg-no-repeat pr-8", className)}>
      {children}
    </select>
  );
}
export function Label({ children, hint, className }: { children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={cn("mb-1.5 flex items-baseline justify-between text-xs font-medium text-ink-2", className)}>
      <span>{children}</span>
      {hint && <span className="font-normal text-faint">{hint}</span>}
    </label>
  );
}
export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <Label hint={hint}>{label}</Label>
      {children}
    </div>
  );
}

export function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn("relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-50", checked ? "bg-forest" : "bg-line-2")}
    >
      <span className={cn("inline-block size-4 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[18px]" : "translate-x-0.5")} />
    </button>
  );
}

export function Segmented<T extends string>({ value, onChange, options, size = "sm" }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; count?: number }[]; size?: "sm" | "md" }) {
  return (
    <div className="inline-flex items-center rounded-lg border border-line bg-paper-2/70 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-md font-medium transition",
            size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-[13px]",
            value === o.value ? "bg-surface text-ink shadow-card" : "text-muted hover:text-ink",
          )}
        >
          {o.label}
          {o.count !== undefined && <span className={cn("num rounded px-1 text-[10px]", value === o.value ? "bg-paper-2 text-ink-2" : "text-faint")}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------ Modal / Drawer ----------------------------- */
function useEsc(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
}
export function Modal({ open, onClose, title, subtitle, children, footer, width = "max-w-lg" }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; width?: string }) {
  useEsc(open, onClose);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-[10vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className={cn("w-full animate-fade-up rounded-2xl border border-line bg-surface shadow-pop", width)} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="rounded-md p-1 text-muted hover:bg-paper-2 hover:text-ink cursor-pointer">
            <X className="size-4" />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 rounded-b-2xl border-t border-line bg-paper/50 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
export function Drawer({ open, onClose, title, children, width = "max-w-xl" }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: string }) {
  useEsc(open, onClose);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]" onMouseDown={onClose}>
      <div className={cn("absolute inset-y-0 right-0 flex w-full flex-col border-l border-line bg-surface shadow-pop", width)} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="text-[15px] font-semibold">{title}</div>
          <button onClick={onClose} className="rounded-md p-1 text-muted hover:bg-paper-2 cursor-pointer">
            <X className="size-4" />
          </button>
        </div>
        <div className="thin-scroll flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/* ---------------------------------- Misc ---------------------------------- */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} />;
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      {icon && <div className="mb-3 grid size-11 place-items-center rounded-xl bg-paper-2 text-muted">{icon}</div>}
      <div className="text-sm font-semibold">{title}</div>
      {body && <p className="mt-1 max-w-sm text-[13px] text-muted">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const AV = ["#1d5b3a", "#5560d8", "#d9931f", "#2f8fc7", "#9b4bb8", "#e2553f", "#3c6e71", "#7a5c3e"];
export function Avatar({ name, size = 28, className }: { name: string; size?: number; className?: string }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <span
      className={cn("inline-grid shrink-0 place-items-center rounded-full font-semibold text-white", className)}
      style={{ width: size, height: size, fontSize: size * 0.38, background: AV[h % AV.length] }}
    >
      {initials(name)}
    </span>
  );
}

export function Delta({ value, invert, className }: { value: number; invert?: boolean; className?: string }) {
  const up = value >= 0;
  const good = invert ? !up : up;
  return (
    <span className={cn("inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold num", good ? "bg-mint text-forest" : "bg-ember-soft text-[#9b2c1b]", className)}>
      {up ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
      {Math.abs(value * 100).toFixed(1)}%
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-grid h-5 min-w-5 place-items-center rounded border border-line bg-surface px-1 font-mono text-[10px] text-muted shadow-card">{children}</kbd>;
}

export function CardBrand({ brand, last4 }: { brand: string; last4?: string }) {
  const colors: Record<string, string> = { visa: "#1a1f71", mastercard: "#eb001b", amex: "#2e77bc", discover: "#ff6000", rupay: "#097a44" };
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
      <span className="inline-grid h-4 w-6 place-items-center rounded-[3px] text-[7px] font-bold uppercase tracking-tight text-white" style={{ background: colors[brand] ?? "#555" }}>
        {brand === "mastercard" ? "MC" : brand.slice(0, 4)}
      </span>
      {last4 && <span className="font-mono">•••• {last4}</span>}
    </span>
  );
}

export function ProviderMark({ name, color, size = 32 }: { name: string; color: string; size?: number }) {
  const light = ["#ffdd35", "#ffde00", "#ffc233"].includes(color);
  return (
    <span className="inline-grid shrink-0 place-items-center rounded-lg font-semibold shadow-card" style={{ width: size, height: size, background: color, color: light ? "#13150f" : "#fff", fontSize: size * 0.42 }}>
      {name[0]}
    </span>
  );
}

export function SectionTitle({ eyebrow, title, children }: { eyebrow?: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        {eyebrow && <div className="mb-1 text-[11px] font-semibold tracking-[0.12em] text-faint uppercase">{eyebrow}</div>}
        <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
      </div>
      {children}
    </div>
  );
}
