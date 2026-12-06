"use client";

import { ArrowRight, ArrowUpRight, BarChart3, CalendarClock, Check, CreditCard, Mail, MessageCircle, MessageSquare, RefreshCw, ScanSearch, ShieldCheck, Smartphone, Sparkles } from "lucide-react";
import Link from "next/link";
import { FEE_WAIVER_USD_CENTS, PAID_PLANS, PLANS, TRIAL } from "@retryhawk/core";
import { HeroAuthLink } from "@/components/site/hero-auth-link";
import type { ReactNode } from "react";
import { Logo } from "@/components/app/logo";
import { Blob } from "@/components/site/blob";
import { RecoveryArea } from "@/components/charts";
import { ChannelBars, CompareChart, DeclineRings, MiniSpark, PaydayHeatmap } from "@/components/site/charts";
import { LeakCalculator } from "@/components/site/leak-calculator";
import { MegaNav } from "@/components/site/mega-nav";
import { CountUp, Marquee, Reveal } from "@/components/site/motion";
import { ScrollStory } from "@/components/site/scroll-story";
import { OverviewSnapshot, ReviewSnapshot, TimelineSnapshot } from "@/components/site/snapshots";
import { ProviderMark } from "@/components/ui";
import { cn } from "@/lib/cn";

const PAD = "px-5 sm:px-10 xl:px-20";

// Sample 30-day series in the same shape the dashboard overview chart uses.
const HERO_SERIES = Array.from({ length: 15 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 10, 3 + i * 2));
  const wave = Math.sin(i * 0.9) * 0.5 + Math.cos(i * 0.37) * 0.5;
  return { date: d.toISOString().slice(0, 10), failed: Math.round(2600 + wave * 900 + i * 60), recovered: Math.round(1500 + wave * 700 + i * 140) };
});
const TICKER = [
  ["Olivia K.", "Team plan", 149, "smart retry"],
  ["Arjun P.", "Pro plan", 49, "email link"],
  ["Lena S.", "Business plan", 399, "card update"],
  ["Mateo G.", "Starter plan", 19, "SMS reminder"],
  ["Hana T.", "Pro annual", 490, "smart retry"],
  ["Felix M.", "Team plan", 149, "WhatsApp"],
  ["Priya S.", "Pro plan", 49, "expiry warning"],
  ["Noah B.", "Business plan", 399, "3DS link"],
] as const;

export default function Landing() {
  return (
    <div className="overflow-x-clip bg-paper">
      <MegaNav pad={PAD} />
      <Hero />
      <Ticker />
      <Stats />
      <Features />
      <Leak />
      <Payday />
      <Declines />
      <Channels />
      <Compare />
      <Control />
      <ScrollStory id="how" pad={PAD} />
      <Integrations />
      <Pricing />
      <Cta />
      <Footer />
    </div>
  );
}

function Eyebrow({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <div className={cn("mb-5 inline-flex items-center gap-2 text-xs font-bold tracking-[0.18em] uppercase", dark ? "text-revive" : "text-forest")}>
      <span className={cn("size-2 rounded-full", dark ? "bg-revive" : "bg-forest")} />
      {children}
    </div>
  );
}

function H2({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("font-display heavy text-[clamp(44px,6.4vw,104px)]", className)}>{children}</h2>;
}

/* ----------------------------------- Hero ---------------------------------- */
function Hero() {
  return (
    <section className={cn("relative flex min-h-[100svh] flex-col justify-center pt-24 pb-10 xl:h-[100svh] xl:max-h-[1000px] xl:min-h-[680px]", PAD)}>
      <Blob seed={3} colors={["#c6f16b", "#a9dc3f"]} className="site-glow pointer-events-none absolute -top-56 -right-64 w-[760px] opacity-50" dur={18} />
      <Blob seed={9} colors={["#e7f6d5", "#c6f16b"]} className="site-glow pointer-events-none absolute top-[55%] -left-72 w-[520px] opacity-50" dur={22} />

      <div className="relative grid items-center gap-10 xl:grid-cols-[1.15fr_1fr] xl:gap-14">
        <div>
          <Reveal>
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-3.5 py-1.5 text-xs font-semibold text-ink-2 shadow-card backdrop-blur">
              <span className="relative flex size-2">
                <span className="ping-soft absolute inset-0 rounded-full bg-forest-2" />
                <span className="relative size-2 rounded-full bg-forest-2" />
              </span>
              Failed payment recovery for subscription businesses
            </div>
          </Reveal>
          <Reveal delay={80}>
            <h1 className="font-display heavy text-[clamp(48px,min(7vw,11.5vh),124px)] text-ink">
              Get your failed
              <br />
              payments <span className="accent">back.</span>
            </h1>
          </Reveal>
          <Reveal delay={160}>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-ink-2">
              RetryHawk connects to Stripe, Paddle and Chargebee. It retries declined cards at the right time, reminds customers by email, SMS and WhatsApp, and warns them before their card expires.
            </p>
          </Reveal>
          <Reveal delay={240}>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className="group inline-flex h-12 items-center gap-2 rounded-full bg-ink pr-3 pl-7 text-[16px] font-semibold text-paper transition hover:bg-forest hover:text-white">
                Start free
                <span className="grid size-9 place-items-center rounded-full bg-revive text-ink transition group-hover:rotate-[-45deg]">
                  <ArrowRight className="size-4" />
                </span>
              </Link>
              <HeroAuthLink />
            </div>
            <p className="mt-4 text-sm text-muted">Free to connect and see your plan. No fee on your first $100 recovered.</p>
          </Reveal>
        </div>

        <Reveal delay={200} className="relative">
          <div className="organic grain dots-dark relative overflow-hidden bg-night p-6 text-white shadow-[0_40px_80px_-30px_rgba(19,21,15,.6)] sm:p-8">
            <div className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-revive/10 blur-3xl" />
            <div className="relative flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-white/55">Recovered revenue · last 30 days</div>
                <div className="mt-2 flex items-end gap-3">
                  <span className="font-display heavy text-[clamp(40px,min(4vw,7vh),68px)] leading-none">
                    <CountUp to={48920} prefix="$" />
                  </span>
                  <span className="mb-1.5 rounded-md bg-revive/15 px-1.5 py-0.5 text-[11px] font-semibold text-revive">↗ 31.2%</span>
                </div>
                <div className="mt-2 text-[13px] text-white/50">
                  That&apos;s <span className="font-medium text-revive">62×</span> what this merchant pays for RetryHawk.
                </div>
              </div>
              <div className="flex gap-4 text-xs text-white/60">
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-revive" /> Recovered</span>
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: "repeating-linear-gradient(90deg,#e2553f 0 4px,transparent 4px 7px)" }} /> Failed</span>
              </div>
            </div>
            <div className="relative -mx-2 mt-3">
              <RecoveryArea data={HERO_SERIES} height={190} />
            </div>
            <div className="relative mt-3 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[.04] px-4 py-3 text-[13px] text-white/75">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-revive text-ink">
                <Sparkles className="size-3.5" />
              </span>
              <span>
                Hawk held a 2am retry and picked <b className="text-white">Friday 9:14am</b>, this customer&apos;s usual payday. It went through.
              </span>
            </div>
          </div>
          <Chip className="-top-5 left-6" r="-4deg" dur="5s" icon={<RefreshCw />} tone="bg-revive text-ink" text="Retry approved" amount="+$149" />
          <Chip className="top-1/3 -right-3 sm:-right-8" r="5deg" dur="6.5s" icon={<CreditCard />} tone="bg-white text-ink" text="Card updated" amount="+$49" />
          <Chip className="-bottom-5 left-1/4" r="-3deg" dur="7s" icon={<Mail />} tone="bg-iris text-white" text="Email opened" amount="2 min ago" />
        </Reveal>
      </div>
    </section>
  );
}

function Chip({ className, icon, text, amount, tone, r, dur }: { className: string; icon: ReactNode; text: string; amount: string; tone: string; r: string; dur: string }) {
  return (
    <div className={cn("floaty absolute z-10 flex items-center gap-2.5 rounded-full py-2 pr-4 pl-2 shadow-pop", tone, className)} style={{ ["--r" as string]: r, ["--dur" as string]: dur }}>
      <span className="grid size-8 place-items-center rounded-full bg-ink/10 [&_svg]:size-4">{icon}</span>
      <span className="text-sm font-semibold">{text}</span>
      <span className="text-sm font-bold opacity-70">{amount}</span>
    </div>
  );
}

/* ---------------------------------- Ticker --------------------------------- */
function Ticker() {
  return (
    <section className="border-y-2 border-ink bg-revive py-5">
      <Marquee speed={45}>
        {TICKER.map(([n, plan, amt, via]) => (
          <span key={n} className="mx-8 flex items-center gap-3 whitespace-nowrap text-[17px] font-semibold text-ink">
            <span className="grid size-8 place-items-center rounded-full bg-night text-[11px] font-bold text-revive">{n.slice(0, 1)}</span>
            {n} <span className="font-medium text-ink/60">{plan}</span>
            <span className="font-display heavy text-[22px]">+${amt}</span>
            <span className="font-medium text-ink/60">via {via}</span>
            <span className="ml-6 text-ink/30">●</span>
          </span>
        ))}
      </Marquee>
    </section>
  );
}

/* ---------------------------------- Stats ---------------------------------- */
function Stats() {
  // Four geometric shapes (arch, stadium, inverted arch, leaf). Each is a
  // rectangle underneath, so the text always stays inside the shape.
  const items = [
    {
      v: 62, unit: "%", label: "of failed revenue recovered on average",
      shape: "rounded-t-[999px] rounded-b-[44px] justify-end pb-12 pt-24",
      tone: "light-island bg-revive text-ink",
      deco: <span className="absolute top-10 left-1/2 size-14 -translate-x-1/2 rounded-full border-[10px] border-ink/10" />,
    },
    {
      v: 4.1, dec: 1, unit: "days", label: "median time from failure to payment",
      shape: "rounded-[999px] justify-center py-20",
      tone: "bg-forest text-white",
      deco: <span className="absolute top-8 left-1/2 h-1.5 w-12 -translate-x-1/2 rounded-full bg-revive/60" />,
    },
    {
      v: 38, unit: "×", label: "average return on the monthly plan",
      shape: "rounded-b-[999px] rounded-t-[44px] justify-start pt-12 pb-24",
      tone: "bg-iris text-white",
      deco: <span className="absolute bottom-10 left-1/2 size-3 -translate-x-1/2 rounded-full bg-white/50 shadow-[18px_0_0_rgba(255,255,255,.3),-18px_0_0_rgba(255,255,255,.3)]" />,
    },
    {
      v: 0, unit: "", label: "card numbers ever stored by RetryHawk",
      shape: "rounded-tl-[999px] rounded-br-[999px] rounded-tr-[44px] rounded-bl-[44px] justify-center py-16",
      tone: "bg-night text-white",
      deco: <span className="absolute top-8 right-8 grid size-10 place-items-center rounded-full bg-revive/15 text-revive"><Check className="size-5" /></span>,
    },
  ];
  return (
    <section id="stats" className={cn("scroll-mt-20 py-28", PAD)}>
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        {items.map((s, i) => (
          <Reveal key={s.label} delay={i * 90}>
            <div
              className={cn(
                "group relative flex min-h-[340px] flex-col items-center overflow-hidden px-8 text-center shadow-[0_30px_60px_-30px_rgba(19,21,15,.45)] transition duration-500 hover:-translate-y-2",
                s.shape,
                s.tone,
              )}
            >
              {s.deco}
              <div className="font-display heavy text-[clamp(56px,5vw,88px)] leading-none">
                <CountUp to={s.v} decimals={s.dec ?? 0} />
                {s.unit && <span className={cn(s.unit === "days" ? "ml-2 text-[0.42em]" : "text-[0.7em]")}>{s.unit}</span>}
              </div>
              <p className="mx-auto mt-3 max-w-[210px] text-[15px] leading-snug font-medium opacity-80">{s.label}</p>
            </div>
          </Reveal>
        ))}
      </div>
      <p className="mt-6 text-center text-xs text-muted">Figures from beta merchants on Stripe, June to November 2026.</p>
    </section>
  );
}

/* ----------------------------------- Leak ---------------------------------- */
function Wave({ flip, color = "var(--color-night)" }: { flip?: boolean; color?: string }) {
  return (
    <svg viewBox="0 0 1440 120" preserveAspectRatio="none" className={cn("block h-[70px] w-full sm:h-[120px]", flip && "rotate-180")} aria-hidden>
      <path d="M0,64 C180,120 360,0 540,40 C720,80 900,128 1080,72 C1260,16 1350,40 1440,56 L1440,120 L0,120 Z" style={{ fill: color }} />
    </svg>
  );
}

function Leak() {
  return (
    <section id="leak">
      <Wave />
      <div className={cn("grain relative bg-night py-24 text-white", PAD)}>
        <Blob seed={41} colors={["#1d5b3a", "#13150f"]} className="pointer-events-none absolute -top-20 right-0 w-[600px] opacity-60" dur={20} />
        <div className="relative grid gap-10 lg:grid-cols-[1.1fr_1fr] lg:items-end">
          <Reveal>
            <Eyebrow dark>Why it matters</Eyebrow>
            <H2>
              About 9% of your revenue <span className="accent-dark">fails</span> every month.
            </H2>
          </Reveal>
          <Reveal delay={100}>
            <p className="max-w-xl text-lg leading-relaxed text-white/65">
              Most of these customers never meant to leave. Their card expired, the bank flagged a charge, or the money landed a day late. Default retries try blindly and say nothing to the customer.
            </p>
          </Reveal>
        </div>
        <Reveal delay={150} className="relative mt-14">
          <LeakCalculator />
        </Reveal>
      </div>
      <Wave flip />
    </section>
  );
}

/* ---------------------------------- Payday --------------------------------- */
function Payday() {
  return (
    <section id="product" className={cn("py-28", PAD)}>
      <div className="grid items-center gap-16 xl:grid-cols-[1fr_1.15fr]">
        <Reveal>
          <Eyebrow>Smart retries</Eyebrow>
          <H2>
            Retry on <span className="accent">payday</span>, not at random.
          </H2>
          <p className="mt-8 max-w-xl text-lg leading-relaxed text-ink-2">
            Insufficient funds is the most common reason a renewal fails. We schedule those retries for the 1st, the 15th and the last business day of the month, at 9am in the customer&apos;s own timezone.
          </p>
          <ul className="mt-8 space-y-3 text-[16px] font-medium">
            {["Local payday patterns for each country", "No retries during the customer's night", "A unique idempotency key on every attempt"].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid size-7 place-items-center rounded-full bg-revive"><Check className="size-4" /></span>
                {t}
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={150}>
          <div className="organic-3 relative bg-surface p-8 shadow-[0_30px_60px_-30px_rgba(19,21,15,.35)] sm:p-10">
            <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-muted">Retry success by day of month</div>
                <div className="font-display heavy text-[40px]">Insufficient funds</div>
              </div>
              <span className="rounded-full bg-mint px-3 py-1 text-xs font-bold text-forest">3.2× more likely on payday</span>
            </div>
            <PaydayHeatmap />
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* --------------------------------- Declines -------------------------------- */
function Declines() {
  const data = [
    { label: "Soft declines", value: 0.74, color: "#a9dc3f", note: "Retried on a schedule" },
    { label: "Authentication required", value: 0.66, color: "#5560d8", note: "Customer gets a 3DS link" },
    { label: "Hard declines", value: 0.58, color: "#e2553f", note: "Card update link, no retries" },
    { label: "Lost or stolen", value: 0.4, color: "#9b4bb8", note: "Never retried" },
  ];
  return (
    <section id="declines" className={cn("relative scroll-mt-24 py-28", PAD)}>
      <Blob seed={57} colors={["#e6e8fb", "#f1e4f5"]} className="site-glow pointer-events-none absolute top-0 left-[30%] w-[700px] opacity-70" dur={24} />
      <div className="relative grid items-center gap-16 xl:grid-cols-[1.1fr_1fr]">
        <Reveal className="order-2 xl:order-1">
          <div className="flex flex-col items-center gap-10 sm:flex-row">
            <DeclineRings data={data} />
            <ul className="w-full space-y-5">
              {data.map((d) => (
                <li key={d.label} className="flex items-center gap-4">
                  <span className="size-4 shrink-0 rounded-full" style={{ background: d.color }} />
                  <div className="flex-1">
                    <div className="font-semibold">{d.label}</div>
                    <div className="text-sm text-muted">{d.note}</div>
                  </div>
                  <span className="font-display heavy text-3xl num">{Math.round(d.value * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
        <Reveal delay={120} className="order-1 xl:order-2">
          <Eyebrow>Decline intelligence</Eyebrow>
          <H2>
            Not every decline should be <span className="accent">retried.</span>
          </H2>
          <p className="mt-8 max-w-xl text-lg leading-relaxed text-ink-2">
            Retrying an expired or stolen card wastes attempts and can get you flagged by card networks. We sort every decline into one of four groups and pick a different plan for each.
          </p>
          <p className="mt-4 text-sm text-muted">Percentages show recovery rate by decline group.</p>
        </Reveal>
      </div>
    </section>
  );
}

/* --------------------------------- Channels -------------------------------- */
function Channels() {
  return (
    <section id="channels" className={cn("scroll-mt-24 py-10", PAD)}>
      <div className="organic-2 grain relative overflow-hidden bg-forest px-6 py-20 text-white sm:px-14">
        <Blob seed={71} colors={["#2f7a51", "#1d5b3a"]} className="pointer-events-none absolute -right-32 -bottom-40 w-[640px]" dur={18} />
        <div className="relative grid items-center gap-16 xl:grid-cols-2">
          <Reveal>
            <Eyebrow dark>Reminders</Eyebrow>
            <H2>
              Reach customers where they <span className="accent-dark">actually read.</span>
            </H2>
            <p className="mt-8 max-w-xl text-lg leading-relaxed text-white/70">
              Email from your own domain, SMS that follows local sender rules, and WhatsApp in the markets that run on it. Every message includes a secure link to update the card and stops the moment the invoice is paid.
            </p>
            <div className="relative mt-12 h-56">
              <Bubble className="top-0 left-0" r="-3deg" dur="6s" icon={<Mail />} tone="bg-white text-ink" title="Northwind" body="Quick heads-up about your Pro payment" />
              <Bubble className="top-20 left-[38%]" r="4deg" dur="7s" icon={<MessageCircle />} tone="light-island bg-[#25d366] text-ink" title="WhatsApp" body="Hi Olivia, your payment of $49 didn't go through" />
              <Bubble className="top-40 left-[8%]" r="-2deg" dur="5.5s" icon={<MessageSquare />} tone="bg-revive text-ink" title="SMS" body="Update your card: nwnd.co/u/8Fk2" />
            </div>
          </Reveal>
          <Reveal delay={150}>
            <div className="organic bg-paper p-8 text-ink sm:p-10">
              <div className="mb-8 flex items-center justify-between">
                <div className="text-lg font-semibold">Click to recovery rate by channel</div>
                <Smartphone className="size-5 text-muted" />
              </div>
              <ChannelBars
                data={[
                  { label: "WhatsApp", value: 38, color: "#25d366" },
                  { label: "Email", value: 31, color: "#1d5b3a" },
                  { label: "In-app banner", value: 27, color: "#5560d8" },
                  { label: "SMS", value: 22, color: "#2f8fc7" },
                ]}
              />
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

function Bubble({ className, icon, title, body, tone, r, dur }: { className: string; icon: ReactNode; title: string; body: string; tone: string; r: string; dur: string }) {
  return (
    <div className={cn("floaty absolute max-w-[300px] rounded-[28px] rounded-bl-md px-4 py-3 shadow-pop", tone, className)} style={{ ["--r" as string]: r, ["--dur" as string]: dur }}>
      <div className="flex items-center gap-2 text-xs font-bold opacity-70 [&_svg]:size-3.5">
        {icon} {title}
      </div>
      <div className="mt-1 text-[15px] font-semibold leading-snug">{body}</div>
    </div>
  );
}

/* --------------------------------- Compare --------------------------------- */
function Compare() {
  return (
    <section className={cn("py-28", PAD)}>
      <div className="grid gap-16 xl:grid-cols-[1fr_1.5fr]">
        <Reveal>
          <Eyebrow>Results</Eyebrow>
          <H2>
            Almost <span className="accent">twice</span> what default retries bring back.
          </H2>
          <div className="mt-12 grid grid-cols-2 gap-4">
            <div className="organic-3 bg-revive p-6">
              <div className="text-sm font-semibold">RetryHawk</div>
              <div className="font-display heavy text-6xl"><CountUp to={72} suffix="%" /></div>
              <MiniSpark values={[0, 14, 26, 35, 42, 48, 53, 57, 60, 64, 72]} color="#1d5b3a" className="mt-3 w-full" />
            </div>
            <div className="organic-2 bg-paper-2 p-6">
              <div className="text-sm font-semibold text-muted">Default retries</div>
              <div className="font-display heavy text-6xl text-muted"><CountUp to={38} suffix="%" /></div>
              <MiniSpark values={[0, 9, 15, 19, 22, 25, 29, 31, 34, 36, 38]} color="#9a9d93" className="mt-3 w-full" />
            </div>
          </div>
        </Reveal>
        <Reveal delay={150}>
          <div className="organic bg-surface p-8 shadow-[0_30px_60px_-30px_rgba(19,21,15,.3)] sm:p-10">
            <div className="mb-6 text-sm font-semibold text-muted">Share of failed revenue recovered, by days since failure</div>
            <div className="pr-10">
              <CompareChart />
            </div>
            <div className="mt-4 flex justify-between pr-10 text-xs font-semibold text-muted">
              <span>Day 0</span>
              <span>Day 7</span>
              <span>Day 14</span>
              <span>Day 21</span>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* --------------------------------- Features -------------------------------- */
function Features() {
  const features = [
    { icon: <CalendarClock />, title: "Smart retry timing", body: "Retries land on paydays, in the customer's morning and around bank patterns, not on a fixed every-3-days rule." },
    { icon: <ScanSearch />, title: "Decline-code playbooks", body: "Different paths for insufficient funds, expired cards, fraud flags, 3D Secure and do-not-honor codes." },
    { icon: <Mail />, title: "Reminders in your voice", body: "Your logo, your tone and your sending domain. A gentle nudge, never a threat." },
    { icon: <CreditCard />, title: "One-click card update", body: "Hosted by your billing provider, so customers fix their card in seconds on any device." },
    { icon: <BarChart3 />, title: "Recovery analytics", body: "Revenue recovered, churn prevented and the best retry windows, by provider, plan and country." },
    { icon: <ShieldCheck />, title: "Secure by design", body: "Token-based access to your billing provider. RetryHawk never sees or stores card numbers." },
  ];
  return (
    <section id="features" className={cn("scroll-mt-24 py-24", PAD)}>
      <Reveal className="max-w-3xl">
        <Eyebrow>Features</Eyebrow>
        <H2>Built to win back revenue, not annoy customers.</H2>
      </Reveal>
      <div className="mt-14 grid items-start gap-10 xl:grid-cols-[1fr_1.15fr]">
        <div className="grid gap-3 sm:grid-cols-2">
          {features.map((f, i) => (
            <Reveal key={f.title} delay={i * 60}>
              <div className={cn("group h-full border border-line bg-surface p-6 transition duration-300 hover:-translate-y-1 hover:shadow-pop", i % 3 === 0 ? "organic" : i % 3 === 1 ? "organic-2" : "organic-3")}>
                <span className="grid size-11 place-items-center rounded-2xl bg-mint text-forest transition group-hover:bg-revive group-hover:text-night [&_svg]:size-5">{f.icon}</span>
                <div className="mt-5 text-[17px] font-semibold tracking-tight">{f.title}</div>
                <p className="mt-2 text-sm leading-relaxed text-muted">{f.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
        <Reveal delay={120} className="relative xl:sticky xl:top-28">
          <OverviewSnapshot />
          <div className="relative z-10 mx-auto -mt-16 w-[88%] sm:w-[70%] xl:absolute xl:-bottom-10 xl:-left-12 xl:mt-0 xl:w-[58%]">
            <TimelineSnapshot />
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------------------------------- Control --------------------------------- */
function Control() {
  const points = [
    "Card network limits, consent and quiet hours are enforced before anything reaches you.",
    "Large charges, cancelling loyal customers, disputes and unclear decline codes wait for your approval.",
    "Every decision shows the checks it ran, its risk score and safer alternatives.",
    "If you don't answer in time, the safest option is used. A timeout never charges or cancels.",
  ];
  return (
    <section id="control" className={cn("scroll-mt-24 py-24", PAD)}>
      <div className="grid items-center gap-14 xl:grid-cols-[1fr_1.2fr]">
        <Reveal>
          <Eyebrow>You stay in control</Eyebrow>
          <H2>
            Risky calls come to <span className="accent">you</span> first.
          </H2>
          <p className="mt-8 max-w-xl text-lg leading-relaxed text-ink-2">
            Most recoveries run on their own. When a decision could cost you a customer or a chargeback, RetryHawk stops and asks, with everything you need to decide in one place.
          </p>
          <ul className="mt-8 space-y-3">
            {points.map((t) => (
              <li key={t} className="flex gap-3 text-[15px]">
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-revive text-night">
                  <Check className="size-3.5" />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={150}>
          <ReviewSnapshot />
        </Reveal>
      </div>
    </section>
  );
}

/* ------------------------------- Integrations ------------------------------ */
function Integrations() {
  const providers: [string, string, string][] = [
    ["Stripe", "#635bff", "Live"],
    ["Paddle", "#ffdd35", "Next"],
    ["Chargebee", "#ff7846", "Next"],
    ["Recurly", "#6b3fa0", "Next"],
    ["Braintree", "#1f1f1f", "Planned"],
    ["PayPal", "#003087", "Planned"],
    ["Lemon Squeezy", "#ffc233", "Next"],
    ["Adyen", "#0abf53", "Planned"],
    ["Checkout.com", "#1f2a44", "Planned"],
    ["Shopify", "#95bf47", "Planned"],
    ["GoCardless", "#1c1b18", "Planned"],
    ["Razorpay", "#3395ff", "Planned"],
  ];
  return (
    <section id="integrations" className={cn("scroll-mt-24 py-24 text-center", PAD)}>
      <Reveal>
        <Eyebrow>Integrations</Eyebrow>
        <H2 className="mx-auto max-w-4xl">One hawk. Every gateway you bill through.</H2>
        <p className="mx-auto mt-6 max-w-xl text-lg text-ink-2">Connect once and RetryHawk watches declines wherever you bill. Messages go out through Postmark, Twilio and WhatsApp.</p>
      </Reveal>
      <div className="mx-auto mt-12 flex max-w-5xl flex-wrap justify-center gap-3">
        {providers.map(([name, color, status], i) => (
          <Reveal key={name} delay={i * 40}>
            <div className="flex items-center gap-3 rounded-full border border-line bg-surface py-2 pr-5 pl-2 shadow-card transition hover:-translate-y-0.5 hover:shadow-pop">
              <ProviderMark name={name} color={color} size={34} />
              <span className="text-[15px] font-semibold">{name}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", status === "Live" ? "bg-revive text-night" : status === "Next" ? "bg-mint text-forest" : "bg-paper-2 text-muted")}>{status}</span>
            </div>
          </Reveal>
        ))}
      </div>
      <p className="mt-8 text-sm text-muted">
        Using something else?{" "}
        <Link href="/contact" className="font-semibold text-forest hover:underline">
          Tell us which gateway
        </Link>
        .
      </p>
    </section>
  );
}

/* --------------------------------- Pricing --------------------------------- */
function Pricing() {
  // Real plans, from the same definition the product bills with.
  const style: Record<string, { cls: string; hot?: boolean; s: string }> = {
    starter: { cls: "organic bg-surface", s: "About 60 failed payments a month" },
    growth: { cls: "organic-2 bg-night text-white", hot: true, s: "About 250 failed payments a month" },
    scale: { cls: "organic-3 bg-surface", s: "800+ failed payments a month" },
  };
  const plans = PAID_PLANS.map((id) => {
    const p = PLANS[id];
    return {
      id,
      n: p.name,
      p: p.priceCents / 100,
      ...style[id],
      f: [
        `${p.credits.toLocaleString()} credits a month`,
        `${p.feePct}% fee on payments we recover`,
        `Up to ${p.stepsPerHour} recovery steps an hour`,
        "Smart retries, reminders, card-update links",
        ...(p.features.paydayLearning ? ["Learns each customer's payday"] : ["Payday-aware timing by country"]),
        ...(p.features.reviewRules ? ["Custom owner-review rules"] : ["Owner review for risky steps"]),
      ],
    };
  });
  return (
    <section id="pricing" className={cn("relative py-28", PAD)}>
      <Blob seed={113} colors={["#e7f6d5", "#c6f16b"]} className="site-glow pointer-events-none absolute top-24 left-1/2 w-[900px] -translate-x-1/2 opacity-50" dur={26} />
      <Reveal className="relative text-center">
        <Eyebrow>Pricing</Eyebrow>
        <H2>See it work before you pay.</H2>
        <p className="mx-auto mt-6 max-w-xl text-lg text-ink-2">Connect Stripe and see every failed payment and the full recovery plan for free. Pay when you want RetryHawk to start recovering.</p>
      </Reveal>
      <Reveal delay={80} className="relative mx-auto mt-12 max-w-5xl">
        <div className="organic-2 flex flex-col items-start justify-between gap-6 bg-forest p-8 text-white sm:flex-row sm:items-center sm:p-10">
          <div>
            <div className="text-xs font-bold tracking-[0.18em] text-revive uppercase">Free until you&apos;re sure</div>
            <div className="font-display heavy mt-2 text-[clamp(30px,3.4vw,48px)]">No risk, start to finish.</div>
            <ul className="mt-3 grid gap-1.5 text-white/75 sm:grid-cols-2">
              <li>Free to connect and see your plan</li>
              <li>{TRIAL.days}-day trial with {TRIAL.credits} credits</li>
              <li>No fee on your first ${FEE_WAIVER_USD_CENTS / 100} recovered</li>
              <li>Recover less than your plan? That month is on us</li>
            </ul>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:w-56">
            <Link href="/signup" className="inline-flex h-12 items-center justify-center rounded-full bg-revive font-bold text-night transition hover:bg-white">
              Connect Stripe free
            </Link>
            <Link href="/docs/pricing" className="inline-flex h-12 items-center justify-center rounded-full border-2 border-white/30 font-semibold text-white transition hover:border-white">
              How pricing works
            </Link>
          </div>
        </div>
      </Reveal>
      <div className="relative mt-16 grid gap-6 lg:grid-cols-3">
        {plans.map((p, i) => (
          <Reveal key={p.n} delay={i * 100}>
            <div className={cn("flex h-full flex-col p-10 shadow-[0_30px_60px_-30px_rgba(19,21,15,.3)] transition duration-500 hover:-translate-y-2", p.cls)}>
              <div className="flex items-center justify-between">
                <span className="text-xl font-bold">{p.n}</span>
                {p.hot && <span className="rounded-full bg-revive px-3 py-1 text-xs font-bold text-ink">Most popular</span>}
              </div>
              <div className={cn("mt-1 text-sm", p.hot ? "text-white/55" : "text-muted")}>{p.s}</div>
              <div className="font-display heavy mt-8 text-[88px]">
                ${p.p}
                <span className={cn("font-sans text-base font-medium tracking-normal", p.hot ? "text-white/55" : "text-muted")}> / month</span>
              </div>
              <ul className="mt-8 flex-1 space-y-3">
                {p.f.map((f) => (
                  <li key={f} className="flex items-center gap-3 text-[15px]">
                    <span className={cn("grid size-6 place-items-center rounded-full", p.hot ? "bg-revive text-ink" : "bg-mint text-forest")}><Check className="size-3.5" /></span>
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href="/signup"
                className={cn("mt-10 inline-flex h-14 items-center justify-center gap-2 rounded-full text-[16px] font-semibold transition", p.hot ? "bg-revive text-ink hover:bg-white" : "bg-ink text-paper hover:bg-forest hover:text-white")}
              >
                Start free trial <ArrowUpRight className="size-4" />
              </Link>
            </div>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ----------------------------------- CTA ----------------------------------- */
function Cta() {
  return (
    <section className={cn("relative grid place-items-center overflow-hidden py-32", PAD)}>
      <Blob seed={131} colors={["#13150f", "#1d5b3a"]} className="pointer-events-none absolute w-[min(1400px,160vw)]" dur={20} variance={0.16} />
      <Reveal className="relative max-w-4xl py-20 text-center text-white">
        <h2 className="font-display heavy text-[clamp(52px,7.5vw,128px)]">
          Keep the customers who <span className="accent-dark">meant to stay.</span>
        </h2>
        <p className="mx-auto mt-8 max-w-lg text-lg text-white/70">Connect Stripe in five minutes and see how much is recoverable before you pay anything.</p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link href="/signup" className="inline-flex h-14 items-center gap-2 rounded-full bg-revive px-8 text-[16px] font-bold text-ink transition hover:bg-white">
            Start free <ArrowRight className="size-4" />
          </Link>
          <Link href="/dashboard/simulator" className="inline-flex h-14 items-center rounded-full border-2 border-white/30 px-8 text-[16px] font-semibold text-white transition hover:border-white">
            Try the simulator
          </Link>
        </div>
      </Reveal>
    </section>
  );
}

/* ---------------------------------- Footer --------------------------------- */
function Footer() {
  const cols: [string, string[]][] = [
    ["Product", ["Smart retries", "Reminders", "Card expiry warnings", "Reports"]],
    ["Company", ["About", "Contact", "Careers", "Docs", "Status"]],
    ["Legal", ["Privacy", "Terms", "Data processing", "Security"]],
  ];
  return (
    <footer className="overflow-hidden bg-night pt-20 text-white">
      <div className={cn("grid gap-12 md:grid-cols-[1.4fr_1fr_1fr_1fr]", PAD)}>
        <div>
          <Logo dark />
          <p className="mt-4 max-w-xs text-sm text-white/50">Failed payment recovery for subscription businesses. Built in Australia, used worldwide.</p>
        </div>
        {cols.map(([h, links]) => (
          <div key={h}>
            <div className="mb-4 text-xs font-bold tracking-[0.18em] text-white/40 uppercase">{h}</div>
            <ul className="space-y-2.5 text-[15px] text-white/75">
              {links.map((l) => (
                <li key={l}>
                  <Link href={l === "Contact" ? "/contact" : "#"} className="hover:text-revive">{l}</Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className={cn("mt-16 flex flex-wrap justify-between gap-2 border-t border-white/10 py-6 text-xs text-white/40", PAD)}>
        <span>© 2026 RetryHawk</span>
        <span>We never store card numbers.</span>
      </div>
      <div className="font-display heavy -mb-[0.18em] text-center text-[19vw] leading-none text-revive select-none">RetryHawk</div>
    </footer>
  );
}
