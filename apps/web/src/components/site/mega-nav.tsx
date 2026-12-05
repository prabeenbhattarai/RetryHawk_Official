"use client";

import {
  ArrowRight, BarChart3, BookOpen, Briefcase, CalendarClock, ChevronDown, CircleHelp, Code2, CreditCard, FileText, FlaskConical, Globe2, GraduationCap, Mail,
  Menu, MessageCircle, MessageSquare, MonitorSmartphone, Plug, RefreshCw, ScanSearch, ShoppingBag, Building2, Users, Webhook, X, Calculator, Activity,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Logo, NavLogo } from "@/components/app/logo";
import { ThemeToggle } from "@/components/theme";
import { cn } from "@/lib/cn";
import { initials, useSession } from "@/lib/use-session";

type Item = { label: string; desc: string; href?: string; icon: ReactNode; soon?: boolean };
type Column = { title: string; items: Item[] };
type Menu = { id: string; label: string; columns: Column[]; feature: ReactNode; footer?: { label: string; href: string } };

const PROVIDERS: { name: string; color: string; soon?: boolean }[] = [
  { name: "Stripe", color: "#635bff" },
  { name: "Paddle", color: "#ffdd35" },
  { name: "Chargebee", color: "#ff7846" },
  { name: "Recurly", color: "#6b3fa0" },
  { name: "Braintree", color: "#1f1f1f" },
  { name: "PayPal", color: "#003087" },
  { name: "Lemon Squeezy", color: "#ffc233" },
  { name: "Shopify", color: "#95bf47", soon: true },
  { name: "GoCardless", color: "#1c1b18", soon: true },
];

const MENUS: Menu[] = [
  {
    id: "product",
    label: "Product",
    columns: [
      {
        title: "Recover",
        items: [
          { label: "Smart retries", desc: "Timed for paydays and the customer's local morning", href: "/#product", icon: <RefreshCw /> },
          { label: "Decline intelligence", desc: "Soft, hard, 3DS and fraud each get their own plan", href: "/#declines", icon: <ScanSearch /> },
          { label: "Card update page", desc: "Hosted by your billing provider, branded by you", href: "/dashboard/simulator", icon: <CreditCard /> },
          { label: "Expiry warnings", desc: "Reminders 30, 14 and 7 days before a card expires", href: "/dashboard/pre-dunning", icon: <CalendarClock /> },
        ],
      },
      {
        title: "Reach",
        items: [
          { label: "Email", desc: "Sent from your own domain with SPF, DKIM and DMARC", href: "/#channels", icon: <Mail /> },
          { label: "SMS", desc: "Local sender rules and opt-out handling built in", href: "/#channels", icon: <MessageSquare /> },
          { label: "WhatsApp", desc: "Approved templates for markets that live on it", href: "/#channels", icon: <MessageCircle /> },
          { label: "In-app banner", desc: "Show a payment notice inside your product", icon: <MonitorSmartphone />, soon: true },
        ],
      },
      {
        title: "Measure",
        items: [
          { label: "Recovery dashboard", desc: "Revenue recovered, rate and what's at risk", href: "/dashboard", icon: <BarChart3 /> },
          { label: "Payment timelines", desc: "Every retry, message and click for each customer", href: "/dashboard/payments", icon: <Activity /> },
        ],
      },
    ],
    feature: (
      <Link href="/dashboard/simulator" className="group dots-dark flex h-full flex-col justify-between rounded-[28px] bg-night p-6 text-white">
        <div>
          <span className="grid size-10 place-items-center rounded-2xl bg-revive text-ink">
            <FlaskConical className="size-5" />
          </span>
          <div className="font-display heavy mt-5 text-[28px] leading-tight">Watch a payment get recovered</div>
          <p className="mt-2 text-sm text-white/60">Send a test decline through the flow simulator and step through every retry and message.</p>
        </div>
        <svg viewBox="0 0 200 60" className="my-4 w-full">
          <path d="M0,52 C30,50 40,30 70,34 C100,38 110,14 140,16 C165,18 180,6 200,4" fill="none" stroke="#c6f16b" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-revive">
          Open the simulator <ArrowRight className="size-4 transition group-hover:translate-x-1" />
        </span>
      </Link>
    ),
    footer: { label: "Create your account", href: "/signup" },
  },
  {
    id: "solutions",
    label: "Solutions",
    columns: [
      {
        title: "By business",
        items: [
          { label: "SaaS", desc: "Monthly and annual plans on Stripe or Chargebee", href: "/#product", icon: <Code2 /> },
          { label: "Memberships and courses", desc: "Creators on Paddle, Lemon Squeezy or Stripe", href: "/#channels", icon: <GraduationCap /> },
          { label: "Subscription ecommerce", desc: "Boxes and refills on Shopify subscription apps", href: "/dashboard/integrations", icon: <ShoppingBag /> },
          { label: "Mid-market", desc: "Several billing accounts, teams and SSO", href: "/#pricing", icon: <Building2 /> },
        ],
      },
      {
        title: "By region",
        items: [
          { label: "Australia and New Zealand", desc: "BECS and PayTo, Spam Act compliant reminders", href: "/dashboard/integrations", icon: <Globe2 /> },
          { label: "Europe and UK", desc: "SEPA, Bacs, SCA and GDPR ready", href: "/dashboard/integrations", icon: <Globe2 /> },
          { label: "India", desc: "UPI AutoPay, e-mandates and DLT registered SMS", href: "/dashboard/integrations", icon: <Globe2 /> },
          { label: "Latin America", desc: "PIX, Boleto and WhatsApp-first messaging", href: "/dashboard/integrations", icon: <Globe2 /> },
        ],
      },
    ],
    feature: (
      <div className="flex h-full flex-col justify-between rounded-[28px] bg-revive p-6 text-ink">
        <div className="text-sm font-semibold">Average result for beta merchants</div>
        <div>
          <div className="font-display heavy text-[64px] leading-none">62%</div>
          <p className="mt-2 text-sm text-ink/70">of failed revenue recovered within 21 days of the first decline.</p>
        </div>
        <div className="flex h-16 items-end gap-1.5">
          {[30, 42, 38, 55, 48, 63, 58, 70, 66, 78].map((h, i) => (
            <span key={i} className="flex-1 rounded-full bg-forest" style={{ height: `${h}%`, opacity: 0.4 + i * 0.06 }} />
          ))}
        </div>
      </div>
    ),
    footer: { label: "Talk to us about your setup", href: "/contact" },
  },
  {
    id: "integrations",
    label: "Integrations",
    columns: [
      {
        title: "Messaging",
        items: [
          { label: "Postmark, Resend and SES", desc: "Transactional email with your domain", href: "/dashboard/integrations", icon: <Mail /> },
          { label: "Twilio and Vonage", desc: "SMS with country sender rules", href: "/dashboard/integrations", icon: <MessageSquare /> },
          { label: "WhatsApp Business", desc: "Meta Cloud API or 360dialog", href: "/dashboard/integrations", icon: <MessageCircle /> },
        ],
      },
      {
        title: "Your tools",
        items: [
          { label: "Slack and Teams", desc: "Alerts for recoveries and large failures", href: "/dashboard/integrations", icon: <Users /> },
          { label: "HubSpot and Salesforce", desc: "Flag at-risk accounts for your team", href: "/dashboard/integrations", icon: <Briefcase /> },
          { label: "Zapier, Make and webhooks", desc: "Send recovery events anywhere", href: "/dashboard/developers", icon: <Webhook /> },
        ],
      },
    ],
    feature: (
      <div className="flex h-full flex-col rounded-[28px] border border-line bg-paper p-6">
        <div className="text-sm font-semibold">Billing providers</div>
        <div className="mt-4 grid flex-1 grid-cols-3 gap-2">
          {PROVIDERS.map((p) => (
            <div key={p.name} className="relative flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-surface p-2 text-center shadow-card">
              <span
                className="grid size-8 place-items-center rounded-xl text-sm font-bold"
                style={{ background: p.color, color: ["#ffdd35", "#ffc233"].includes(p.color) ? "#13150f" : "#fff" }}
              >
                {p.name[0]}
              </span>
              <span className="text-[11px] leading-tight font-medium">{p.name}</span>
              {p.soon && <span className="absolute top-1 right-1 rounded-full bg-paper-2 px-1.5 text-[9px] font-semibold text-muted">Soon</span>}
            </div>
          ))}
        </div>
      </div>
    ),
    footer: { label: "Browse all 29 integrations", href: "/dashboard/integrations" },
  },
  {
    id: "resources",
    label: "Resources",
    columns: [
      {
        title: "Learn",
        items: [
          { label: "Revenue loss calculator", desc: "See what failed payments cost you each year", href: "/#leak", icon: <Calculator /> },
          { label: "Decline code guide", desc: "What each Stripe code means and what to do", href: "/#declines", icon: <BookOpen /> },
          { label: "Reminder email templates", desc: "Copy that customers actually respond to", href: "/dashboard/templates", icon: <FileText /> },
          { label: "Blog", desc: "Notes on involuntary churn and billing", icon: <FileText />, soon: true },
        ],
      },
      {
        title: "Developers",
        items: [
          { label: "API and webhooks", desc: "Keys, event log and replay", href: "/dashboard/developers", icon: <Code2 /> },
          { label: "Help centre", desc: "Setup guides and answers", icon: <CircleHelp />, soon: true },
          { label: "Contact us", desc: "Sole traders and custom plans", href: "/contact", icon: <Plug /> },
        ],
      },
    ],
    feature: (
      <Link href="/#leak" className="group flex h-full flex-col justify-between rounded-[28px] bg-forest p-6 text-white">
        <div className="text-sm font-semibold text-revive">Free tool</div>
        <div>
          <div className="font-display heavy text-[28px] leading-tight">How much revenue are failed payments costing you?</div>
          <p className="mt-2 text-sm text-white/60">Move one slider and get a 12-month estimate.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-revive">
          Try the calculator <ArrowRight className="size-4 transition group-hover:translate-x-1" />
        </span>
      </Link>
    ),
  },
];

export function MegaNav({ pad }: { pad: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const session = useSession();
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openMenu = (id: string) => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(id);
  };
  const scheduleClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(null), 160);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(null);
        setMobile(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.body.style.overflow = mobile ? "hidden" : "";
  }, [mobile]);

  const active = MENUS.find((m) => m.id === open);

  return (
    <header className={cn("fixed inset-x-0 top-0 z-40 py-4", pad)} onMouseLeave={scheduleClose}>
      <div className="relative grid h-14 grid-cols-[1fr_auto] items-center gap-6 rounded-full border border-ink/10 bg-paper/80 pr-2 pl-5 shadow-[0_8px_30px_-12px_rgba(19,21,15,.25)] backdrop-blur-xl xl:grid-cols-[1fr_auto_1fr]">
        <Link href="/" aria-label="RetryHawk home" className="flex items-center justify-self-start" onClick={() => setOpen(null)}>
          <NavLogo />
        </Link>

        <nav className="hidden items-center gap-1 xl:flex" aria-label="Main">
          {MENUS.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-expanded={open === m.id}
              aria-controls={`mega-${m.id}`}
              onMouseEnter={() => openMenu(m.id)}
              onFocus={() => openMenu(m.id)}
              onClick={() => setOpen((o) => (o === m.id ? null : m.id))}
              className={cn(
                "inline-flex h-10 cursor-pointer items-center gap-1 rounded-full px-4 text-[14px] font-medium transition",
                open === m.id ? "bg-ink text-paper" : "text-ink-2 hover:bg-ink/5",
              )}
            >
              {m.label}
              <ChevronDown className={cn("size-3.5 transition", open === m.id && "rotate-180")} />
            </button>
          ))}
          <Link href="/#pricing" onMouseEnter={scheduleClose} className="inline-flex h-10 items-center rounded-full px-4 text-[14px] font-medium text-ink-2 hover:bg-ink/5">
            Pricing
          </Link>
          <Link href="/contact" onMouseEnter={scheduleClose} className="inline-flex h-10 items-center rounded-full px-4 text-[14px] font-medium text-ink-2 hover:bg-ink/5">
            Contact
          </Link>
        </nav>

        <div className="flex items-center gap-3 justify-self-end">
          <ThemeToggle className="hidden sm:grid" />
          {session?.signedIn ? (
            <Link href="/dashboard" title={session.name ? `Signed in as ${session.name}` : undefined} className="hidden h-10 shrink-0 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-semibold whitespace-nowrap text-paper transition hover:bg-forest hover:text-white sm:inline-flex xl:pl-1.5">
              <span className="hidden size-7 place-items-center rounded-full bg-revive text-[11px] font-bold text-ink xl:grid">{initials(session.name)}</span>
              Dashboard <ArrowRight className="size-4" />
            </Link>
          ) : (
            <>
              <Link href="/login" className="hidden px-2 text-[14px] font-semibold whitespace-nowrap text-ink sm:block">
                Sign in
              </Link>
              <Link href="/signup" className="hidden h-10 shrink-0 items-center gap-1.5 rounded-full bg-ink px-5 text-[14px] font-semibold whitespace-nowrap text-paper transition hover:bg-forest hover:text-white sm:inline-flex">
                Start free <ArrowRight className="size-4" />
              </Link>
            </>
          )}
          <button type="button" aria-label="Open menu" onClick={() => setMobile(true)} className="grid size-10 cursor-pointer place-items-center rounded-full bg-ink text-paper xl:hidden">
            <Menu className="size-5" />
          </button>
        </div>
      </div>

      {/* Desktop mega panel */}
      {active && (
        <div
          id={`mega-${active.id}`}
          onMouseEnter={() => openMenu(active.id)}
          onMouseLeave={scheduleClose}
          className="absolute inset-x-0 top-[84px] hidden xl:block"
          style={{ paddingInline: "inherit" }}
        >
          <div className={cn("mx-auto max-w-[1180px] animate-fade-up overflow-hidden rounded-[36px] border border-line bg-surface shadow-[0_40px_80px_-30px_rgba(19,21,15,.35)]")} key={active.id}>
            <div className="grid grid-cols-[1fr_340px] gap-2 p-3">
              <div className={cn("grid gap-2 p-4", active.columns.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
                {active.columns.map((col) => (
                  <div key={col.title}>
                    <div className="mb-2 px-3 text-[11px] font-bold tracking-[0.16em] text-faint uppercase">{col.title}</div>
                    <ul className="space-y-0.5">
                      {col.items.map((it) => (
                        <li key={it.label}>
                          <MenuLink item={it} onNavigate={() => setOpen(null)} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <div className="min-h-[300px]">{active.feature}</div>
            </div>
            {active.footer && (
              <Link href={active.footer.href} onClick={() => setOpen(null)} className="group flex items-center justify-between border-t border-line bg-paper/60 px-7 py-4 text-sm font-semibold text-ink hover:bg-paper">
                {active.footer.label}
                <ArrowRight className="size-4 transition group-hover:translate-x-1" />
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Mobile sheet */}
      {mobile && <MobileMenu onClose={() => setMobile(false)} />}
    </header>
  );
}

function MenuLink({ item, onNavigate }: { item: Item; onNavigate: () => void }) {
  const inner = (
    <>
      <span className={cn("mt-0.5 grid size-9 shrink-0 place-items-center rounded-2xl transition [&_svg]:size-4", item.soon ? "bg-paper-2 text-faint" : "bg-mint text-forest group-hover:bg-revive group-hover:text-ink")}>
        {item.icon}
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          {item.label}
          {item.soon && <span className="rounded-full bg-paper-2 px-2 py-0.5 text-[10px] font-semibold text-muted">Soon</span>}
        </span>
        <span className="mt-0.5 block text-[13px] leading-snug text-muted">{item.desc}</span>
      </span>
    </>
  );
  if (item.soon || !item.href) return <div className="flex cursor-default gap-3 rounded-2xl px-3 py-2.5 opacity-70">{inner}</div>;
  return (
    <Link href={item.href} onClick={onNavigate} className="group flex gap-3 rounded-2xl px-3 py-2.5 transition hover:bg-paper">
      {inner}
    </Link>
  );
}

function MobileMenu({ onClose }: { onClose: () => void }) {
  const session = useSession();
  const [section, setSection] = useState<string | null>("product");
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-paper text-ink xl:hidden">
      <div className="flex h-20 items-center justify-between px-5">
        <Logo />
        <button type="button" aria-label="Close menu" onClick={onClose} className="grid size-10 cursor-pointer place-items-center rounded-full bg-ink text-paper">
          <X className="size-5" />
        </button>
      </div>
      <div className="thin-scroll flex-1 overflow-y-auto px-5 pb-6">
        {MENUS.map((m) => (
          <div key={m.id} className="border-b border-line">
            <button
              type="button"
              aria-expanded={section === m.id}
              onClick={() => setSection((s) => (s === m.id ? null : m.id))}
              className="font-display heavy flex w-full cursor-pointer items-center justify-between py-5 text-[30px]"
            >
              {m.label}
              <ChevronDown className={cn("size-6 transition", section === m.id && "rotate-180")} />
            </button>
            {section === m.id && (
              <div className="animate-fade-up space-y-5 pb-6">
                {m.columns.map((c) => (
                  <div key={c.title}>
                    <div className="mb-1 text-[11px] font-bold tracking-[0.16em] text-faint uppercase">{c.title}</div>
                    {c.items.map((it) => (
                      <MenuLink key={it.label} item={it} onNavigate={onClose} />
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        <Link href="/#pricing" onClick={onClose} className="font-display heavy block border-b border-line py-5 text-[30px]">
          Pricing
        </Link>
        <Link href="/contact" onClick={onClose} className="font-display heavy block border-b border-line py-5 text-[30px]">
          Contact
        </Link>
      </div>
      <div className="flex items-center justify-between border-t border-line px-5 pt-4 text-sm font-medium text-muted">
        Appearance <ThemeToggle />
      </div>
      {session?.signedIn ? (
        <div className="border-t border-line p-5">
          <Link href="/dashboard" onClick={onClose} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink font-semibold text-paper">
            Open dashboard <ArrowRight className="size-4" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 border-t border-line p-5">
          <Link href="/login" onClick={onClose} className="inline-flex h-12 items-center justify-center rounded-full border-2 border-ink font-semibold">
            Sign in
          </Link>
          <Link href="/signup" onClick={onClose} className="inline-flex h-12 items-center justify-center rounded-full bg-ink font-semibold text-paper">
            Start free
          </Link>
        </div>
      )}
    </div>
  );
}
