import { cn } from "@/lib/cn";

/*
 * The RetryHawk mark: a hawk's head whose neck curls into a retry arrow.
 * Paths come from public/brand/*.svg. Colors use CSS classes (globals.css, "Brand mark")
 * so the mark follows the theme: ink body on light, lime body on dark.
 */
const RING = "M50 24 A30 30 0 1 0 78.2 64.3";
const ARROW = "M82.3 52 L89 69.5 L67.5 62 Z";
const HEAD = "M40 22 C45 16 53 13.5 61 14 C72 14.5 81 21 81 31.5 C81 37 78.5 41 74 43.5 C75 38 73 34.5 68.5 34 L59 34 C56 31.5 52 29.5 47 29.5 Z";
const EYE = "M53 21.5 L69 19.5 L64 25.5 C60 26 56 25 53 21.5 Z";

type Tone = "auto" | "light" | "dark";

/** tone "auto" follows the theme; "dark" is the lime mark for night panels; "light" is always ink. */
export function LogoMark({ className, dark, tone, halo }: { className?: string; dark?: boolean; tone?: Tone; halo?: boolean }) {
  const t: Tone = tone ?? (dark ? "dark" : "auto");
  return (
    <svg viewBox={halo ? "6 6 92 92" : "10 10 84 84"} className={cn("rh-mark size-7 shrink-0", `rh-mark-${t}`, className)} aria-hidden>
      {halo && (
        <g className="rh-halo" strokeLinejoin="round">
          <path d={RING} fill="none" strokeWidth="19" />
          <path d={ARROW} strokeWidth="8" />
          <path d={HEAD} strokeWidth="8" />
        </g>
      )}
      <path d={RING} fill="none" strokeWidth="11" className="rh-body-stroke" />
      <path d={ARROW} className="rh-arrow" />
      <path d={HEAD} className="rh-body" />
      <path d={EYE} className="rh-eye" />
      <circle cx="63" cy="22" r="1.7" className="rh-pupil" />
    </svg>
  );
}

export function Wordmark({ dark, className }: { dark?: boolean; className?: string }) {
  return (
    <span className={cn("font-display text-[24px] leading-none", dark ? "text-white" : "text-ink", className)}>
      <span className="font-medium">Retry</span>
      <span className={cn("font-bold", dark ? "text-revive" : "rh-word-accent")}>Hawk</span>
    </span>
  );
}

export function Logo({ className, dark }: { className?: string; dark?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark dark={dark} className="size-8" />
      <Wordmark dark={dark} />
    </span>
  );
}

/**
 * Navbar logo: the haloed mark sits in a medallion that hangs over the edge of the pill bar.
 * It rolls in on load and rolls once more on hover, like the retry arrow turning over.
 */
export function NavLogo() {
  return (
    <span className="rh-navlogo group inline-flex items-center gap-2.5">
      <span className="rh-medallion relative -my-5 -ml-8 grid size-[72px] translate-y-[4px] shrink-0 place-items-center rounded-full">
        <LogoMark halo className="rh-roll size-[56px]" />
      </span>
      <Wordmark />
    </span>
  );
}
