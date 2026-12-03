import { cn } from "@/lib/cn";

export function LogoMark({ className, dark }: { className?: string; dark?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} aria-hidden>
      <rect width="32" height="32" rx="9" fill={dark ? "#c6f16b" : "#13150f"} />
      <path
        d="M22.5 11.2A8 8 0 1 0 24 16"
        fill="none"
        stroke={dark ? "#13150f" : "#c6f16b"}
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path d="M24.6 7.6v4.6H20" fill="none" stroke={dark ? "#13150f" : "#c6f16b"} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="16" r="2.4" fill={dark ? "#13150f" : "#c6f16b"} />
    </svg>
  );
}

export function Logo({ className, dark }: { className?: string; dark?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark dark={dark} />
      <span className={cn("font-display text-[24px] leading-none", dark ? "text-white" : "text-ink")}>
        <span className="font-medium">Retry</span><span className={cn("font-bold", dark ? "text-revive" : "text-forest")}>Hawk</span>
      </span>
    </span>
  );
}
