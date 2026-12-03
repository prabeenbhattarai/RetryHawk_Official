"use client";

import { Check, CreditCard, Mail, MessageCircle, RefreshCw, ScanSearch, XCircle } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

// Pinned "scroll story". The outer section is several screens tall and the
// inner panel is position: sticky, so the page keeps its native scrolling
// while the panel stays put and swaps content as you move through the steps.
// After the last step the sticky panel releases and the page scrolls on.

const STEPS = [
  {
    key: "fail",
    eyebrow: "Day 0, 02:14",
    title: "A renewal fails",
    body: "Olivia's $149 Team plan renewal is declined by her bank. Stripe tells RetryHawk within seconds, and the event is verified and recorded once, even if it arrives twice.",
  },
  {
    key: "classify",
    eyebrow: "Day 0, 02:14",
    title: "We read the decline",
    body: "The code is insufficient_funds. That is a soft decline, so the card is fine and a retry is worth it. A stolen card or expired card would get a different plan.",
  },
  {
    key: "schedule",
    eyebrow: "Day 0, 02:15",
    title: "The retry is timed for payday",
    body: "Instead of retrying tomorrow, the retry is booked for the 15th, when Olivia is most likely to have funds, at 9am in her own timezone.",
  },
  {
    key: "remind",
    eyebrow: "Day 0 and day 3",
    title: "Olivia gets a friendly heads-up",
    body: "An email from your own domain explains what happened, with a secure link to update the card. A WhatsApp nudge follows on day 3 if she hasn't opened it.",
  },
  {
    key: "paid",
    eyebrow: "Day 13, 09:00",
    title: "Paid, and everything stops",
    body: "The retry goes through. The invoice is marked paid, every remaining message is cancelled, and the recovery is credited to the smart retry in your dashboard.",
  },
] as const;

export function ScrollStory({ id, pad }: { id?: string; pad: string }) {
  const outer = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const el = outer.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const total = r.height - window.innerHeight;
      setProgress(Math.min(1, Math.max(0, -r.top / Math.max(1, total))));
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  const n = STEPS.length;
  const active = Math.min(n - 1, Math.floor(progress * n));
  const step = STEPS[active];

  // Jump to a step by scrolling the page to that point of the section
  const goTo = (i: number) => {
    const el = outer.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const total = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + ((i + 0.5) / n) * total, behavior: "smooth" });
  };

  return (
    <section id={id} ref={outer} className="relative bg-night text-white" style={{ height: `${n * 85 + 15}vh` }}>
      <div className={cn("grain sticky top-0 flex h-[100svh] flex-col justify-center overflow-hidden pt-20 pb-8", pad)}>
        <div className="pointer-events-none absolute top-1/2 right-[-10%] size-[60vh] -translate-y-1/2 rounded-full bg-revive/10 blur-3xl" />

        <div className="relative grid items-center gap-4 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
          {/* Text side */}
          <div>
            <div className="mb-3 inline-flex items-center gap-2 text-xs font-bold tracking-[0.18em] text-revive uppercase lg:mb-5">
              <span className="size-2 rounded-full bg-revive" /> How a payment gets recovered
            </div>

            <div className="flex gap-6 lg:gap-8">
              {/* Step rail */}
              <ol className="relative hidden flex-col justify-between py-1 sm:flex" aria-label="Steps">
                <span className="absolute top-2 bottom-2 left-[11px] w-0.5 rounded-full bg-white/10" />
                <span className="absolute top-2 left-[11px] w-0.5 rounded-full bg-revive transition-[height] duration-300" style={{ height: `calc(${(active / (n - 1)) * 100}% - 16px)` }} />
                {STEPS.map((s, i) => (
                  <li key={s.key} className="relative">
                    <button
                      type="button"
                      onClick={() => goTo(i)}
                      aria-label={`Step ${i + 1}: ${s.title}`}
                      aria-current={i === active ? "step" : undefined}
                      className={cn(
                        "grid size-6 cursor-pointer place-items-center rounded-full text-[10px] font-bold transition",
                        i < active ? "bg-revive text-ink" : i === active ? "bg-revive text-ink ring-4 ring-revive/25" : "bg-night-2 text-white/40 ring-1 ring-white/15",
                      )}
                    >
                      {i < active ? <Check className="size-3" /> : i + 1}
                    </button>
                  </li>
                ))}
              </ol>

              <div className="min-h-[210px] flex-1 sm:min-h-[260px] lg:min-h-[340px]">
                <div className="mb-2 flex items-baseline gap-3 text-white/45 lg:mb-4">
                  <span className="font-display heavy text-[22px] text-white num">{String(active + 1).padStart(2, "0")}</span>
                  <span className="text-sm">/ {String(n).padStart(2, "0")}</span>
                  <span className="ml-2 text-sm">{step.eyebrow}</span>
                </div>
                <div key={step.key} className="animate-fade-up">
                  <h2 className="font-display heavy text-[clamp(30px,5vw,80px)]">{step.title}</h2>
                  <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-white/65 lg:mt-6 lg:text-[17px]">{step.body}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Visual side: drawn at 560x448 and scaled to fit, so it looks identical on every screen */}
          <FitBox className="mx-auto w-[min(100%,52svh)] lg:w-full lg:max-w-[560px]">
            <Layer show={active === 0}><FailVisual /></Layer>
            <Layer show={active === 1}><ClassifyVisual /></Layer>
            <Layer show={active === 2}><ScheduleVisual /></Layer>
            <Layer show={active === 3}><RemindVisual /></Layer>
            <Layer show={active === 4}><PaidVisual /></Layer>
          </FitBox>
        </div>

        {/* Progress bar + hint */}
        <div className="relative mt-3 flex items-center gap-4 text-xs text-white/45 lg:mt-8">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-revive" style={{ width: `${progress * 100}%` }} />
          </div>
          <span className="whitespace-nowrap">{progress < 0.98 ? "Keep scrolling" : "Done"}</span>
        </div>
      </div>
    </section>
  );
}

const DESIGN_W = 560;
const DESIGN_H = 448;

function FitBox({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / DESIGN_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={cn("relative aspect-[5/4]", className)}>
      <div className="absolute top-0 left-0 origin-top-left" style={{ width: DESIGN_W, height: DESIGN_H, transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}

function Layer({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden={!show}
      className={cn("absolute inset-0 transition-all duration-500 ease-out", show ? "translate-y-0 scale-100 opacity-100" : "pointer-events-none translate-y-6 scale-[.97] opacity-0")}
    >
      {children}
    </div>
  );
}

/* ---------------------------------- Visuals --------------------------------- */

function InvoiceCard({ status, children }: { status: ReactNode; children?: ReactNode }) {
  return (
    <div className="light-island organic absolute inset-x-[6%] top-[10%] bg-surface p-6 text-ink shadow-[0_40px_80px_-30px_rgba(0,0,0,.7)] sm:p-8">
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-full bg-iris text-sm font-bold text-white">OK</span>
        <div className="flex-1">
          <div className="text-[15px] font-semibold">Olivia Kim</div>
          <div className="text-xs text-muted">Team plan · monthly · Visa •••• 4242</div>
        </div>
        {status}
      </div>
      <div className="mt-6 flex items-end justify-between">
        <div>
          <div className="text-xs text-muted">Invoice in_1QxP7</div>
          <div className="font-display heavy text-[56px] leading-none">$149.00</div>
        </div>
        <span className="text-xs text-muted">Stripe</span>
      </div>
      {children}
    </div>
  );
}

function FailVisual() {
  return (
    <>
      <InvoiceCard status={<span className="inline-flex items-center gap-1 rounded-full bg-ember-soft px-3 py-1 text-xs font-bold text-[#9b2c1b]"><XCircle className="size-3.5" /> Declined</span>} />
      <div className="floaty absolute bottom-[8%] left-[2%] rounded-2xl bg-night-2 px-4 py-3 font-mono text-[12px] text-white/80 shadow-pop ring-1 ring-white/10" style={{ ["--r" as string]: "-2deg" }}>
        <div className="text-revive">invoice.payment_failed</div>
        <div className="text-white/50">signature verified · stored once</div>
      </div>
    </>
  );
}

function ClassifyVisual() {
  return (
    <>
      <InvoiceCard status={<span className="inline-flex items-center gap-1 rounded-full bg-amber-soft px-3 py-1 text-xs font-bold text-[#8a5a0c]"><ScanSearch className="size-3.5" /> Soft decline</span>}>
        <div className="mt-6 grid grid-cols-2 gap-2 text-sm">
          {[
            ["Code", "insufficient_funds"],
            ["Group", "Soft"],
            ["Retry?", "Yes, timed"],
            ["Message", "Friendly, with link"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-paper px-4 py-3">
              <div className="text-[11px] text-muted">{k}</div>
              <div className="font-semibold">{v}</div>
            </div>
          ))}
        </div>
      </InvoiceCard>
    </>
  );
}

function ScheduleVisual() {
  const days = Array.from({ length: 31 }, (_, i) => i + 1);
  return (
    <div className="light-island organic-3 absolute inset-x-[4%] top-[8%] bg-surface p-6 text-ink shadow-[0_40px_80px_-30px_rgba(0,0,0,.7)] sm:p-8">
      <div className="flex items-center justify-between">
        <div className="text-[15px] font-semibold">December</div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-mint px-3 py-1 text-xs font-bold text-forest">
          <RefreshCw className="size-3.5" /> Retry booked
        </span>
      </div>
      <div className="mt-5 grid grid-cols-7 gap-1.5">
        {days.map((d) => (
          <div
            key={d}
            className={cn(
              "grid aspect-square place-items-center rounded-xl text-[13px] font-medium",
              d === 15 ? "bg-forest font-bold text-white ring-4 ring-revive" : d === 1 || d === 31 ? "bg-revive/60" : d === 2 ? "bg-ember-soft text-[#9b2c1b]" : "bg-paper text-muted",
            )}
          >
            {d}
          </div>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="size-3 rounded bg-ember-soft" /> Failed</span>
        <span className="flex items-center gap-1.5"><span className="size-3 rounded bg-revive/60" /> Payday</span>
        <span className="flex items-center gap-1.5"><span className="size-3 rounded bg-forest" /> Retry, 9:00am Sydney time</span>
      </div>
    </div>
  );
}

function RemindVisual() {
  return (
    <>
      <div className="light-island organic-2 absolute inset-x-[4%] top-[4%] bg-surface p-6 text-ink shadow-[0_40px_80px_-30px_rgba(0,0,0,.7)]">
        <div className="flex items-center gap-2 text-xs text-muted">
          <Mail className="size-4" /> <b className="text-ink">Northwind</b> &lt;billing@northwind.io&gt;
        </div>
        <div className="mt-2 text-[15px] font-semibold">Quick heads-up about your Team payment</div>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">Hi Olivia, your bank declined this month&apos;s $149 payment. It takes about 30 seconds to fix.</p>
        <span className="mt-4 inline-flex items-center gap-2 rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-white">
          <CreditCard className="size-4" /> Update payment method
        </span>
      </div>
      <div className="light-island floaty absolute right-[2%] bottom-[6%] max-w-[300px] rounded-[26px] rounded-br-md bg-[#25d366] px-4 py-3 text-ink shadow-pop" style={{ ["--r" as string]: "2deg" }}>
        <div className="flex items-center gap-1.5 text-xs font-bold opacity-70">
          <MessageCircle className="size-3.5" /> WhatsApp · day 3
        </div>
        <div className="mt-1 text-[15px] font-semibold leading-snug">Hi Olivia, your Northwind payment didn&apos;t go through. Update here: nwnd.co/u/8Fk2</div>
      </div>
    </>
  );
}

function PaidVisual() {
  return (
    <>
      <div className="light-island organic absolute inset-x-[6%] top-[10%] bg-revive p-6 text-ink shadow-[0_40px_80px_-30px_rgba(0,0,0,.7)] sm:p-8">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-full bg-ink text-sm font-bold text-revive">OK</span>
          <div className="flex-1">
            <div className="text-[15px] font-semibold">Olivia Kim</div>
            <div className="text-xs text-ink/60">Team plan · monthly</div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-ink px-3 py-1 text-xs font-bold text-revive">
            <Check className="size-3.5" /> Paid
          </span>
        </div>
        <div className="mt-6 font-display heavy text-[64px] leading-none">+$149.00</div>
        <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
          {[
            ["Recovered by", "Smart retry"],
            ["Took", "13 days"],
            ["Messages left", "Cancelled"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-white/50 px-3 py-2.5">
              <div className="text-ink/55">{k}</div>
              <div className="font-semibold">{v}</div>
            </div>
          ))}
        </div>
      </div>
      {[
        ["12%", "8%", "#c6f16b"],
        ["88%", "14%", "#5560d8"],
        ["6%", "78%", "#ffffff"],
        ["92%", "70%", "#c6f16b"],
        ["50%", "92%", "#e2553f"],
      ].map(([l, t, c], i) => (
        <span key={i} className="floaty absolute size-3 rounded-full" style={{ left: l, top: t, background: c, ["--dur" as string]: `${4 + i}s` }} />
      ))}
    </>
  );
}
