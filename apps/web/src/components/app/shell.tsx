"use client";

import {
  Activity, BarChart3, Loader2, Receipt, ExternalLink, Bell, BookOpen, CalendarClock, ChevronsUpDown, CreditCard, FileClock, FlaskConical, LayoutGrid, LogOut,
  Mail, Menu, Plug, Route, Search, Settings, ShieldCheck, Sparkles, Terminal, Wallet, Zap,
} from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, useApi, useOnChange } from "@/lib/client";
import { usd } from "@/lib/format";
import type { OverviewData } from "@/lib/types";
import { Avatar, Button, Kbd, cn } from "@/components/ui";
import { Logo } from "./logo";
import { ThemeToggle } from "@/components/theme";
import { LiveStatus } from "./data-mode";
import { CommandPalette } from "./command-palette";
import { SimulateModal } from "./simulate-modal";
import { NewDataBar } from "./new-data-bar";
import { PracticeBanner } from "./recovery-mode";

type NavItem = { href: string; label: string; icon: ReactNode; badge?: "active" | "new" | "reviews" | "live" };
const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Recover",
    items: [
      { href: "/dashboard", label: "Overview", icon: <LayoutGrid /> },
      { href: "/dashboard/payments", label: "Failed payments", icon: <CreditCard />, badge: "active" },
      { href: "/dashboard/reviews", label: "Review queue", icon: <ShieldCheck />, badge: "reviews" },
      { href: "/dashboard/activity", label: "Live activity", icon: <Activity />, badge: "live" },
      { href: "/dashboard/simulator", label: "Flow simulator", icon: <FlaskConical />, badge: "new" },
      { href: "/dashboard/pre-dunning", label: "Pre-dunning", icon: <CalendarClock /> },
    ],
  },
  {
    group: "Automate",
    items: [
      { href: "/dashboard/sequences", label: "Sequences", icon: <Route /> },
      { href: "/dashboard/templates", label: "Templates", icon: <Mail /> },
    ],
  },
  { group: "Analyze", items: [{ href: "/dashboard/reports", label: "Reports", icon: <BarChart3 /> }] },
  {
    group: "Configure",
    items: [
      { href: "/dashboard/integrations", label: "Integrations", icon: <Plug /> },
      { href: "/dashboard/developers", label: "Developers", icon: <Terminal /> },
      { href: "/dashboard/audit", label: "Audit log", icon: <FileClock /> },
      { href: "/dashboard/settings", label: "Settings", icon: <Settings /> },
      { href: "/dashboard/billing", label: "Plan & billing", icon: <Wallet /> },
      { href: "/dashboard/balance", label: "Balance summary", icon: <Receipt /> },
    ],
  },
];

export type ShellAccount = { name: string; email: string; role: string; merchant: string; plan: string };

export function AppShell({ children, account, setup }: { children: ReactNode; account: ShellAccount; setup?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [simOpen, setSimOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [navPath, setNavPath] = useState(pathname);
  const [connectedNote, setConnectedNote] = useState<number | null>(null);
  if (navPath !== pathname) {
    setNavPath(pathname);
    setMobileNav(false);
    setUserMenu(false);
    setConnectedNote(null);
  }
  const overview = useApi<OverviewData>("/api/overview?range=30d");
  const reviews = useApi<{ counts: { pending: number } }>("/api/reviews?status=pending");
  const reload = useCallback(() => {
    overview.reload();
    reviews.reload();
  }, [overview, reviews]);
  useOnChange(reload);

  // Keep the setup screen in step with the real connection. The layout decides it on the
  // server, but it isn't re-rendered on client navigation, so check on each page change
  // and refresh when it's out of date (disconnected here, in another tab, or from Stripe).
  const connection = useApi<{ connected: boolean; database: boolean }>("/api/live/status");
  const reloadConnection = connection.reload;
  useEffect(() => {
    reloadConnection();
  }, [pathname, reloadConnection]);
  useOnChange(reloadConnection);
  const isConnected = connection.data?.database ? connection.data.connected : undefined;
  useEffect(() => {
    if (isConnected === undefined) return;
    if (isConnected === !!setup) router.refresh();
  }, [isConnected, setup, router]);

  // Back from Stripe Connect: /dashboard?stripe=connected&imported=N
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("stripe") !== "connected") return;
    setConnectedNote(Number(q.get("imported")) || 0);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const isActive = (href: string) => (href === "/dashboard" ? pathname === href : pathname.startsWith(href));
  // With no billing connection there's nothing being recovered: every count reads 0.
  const k = isConnected === false ? undefined : overview.data?.kpis;
  const pendingReviews = isConnected === false ? 0 : (reviews.data?.counts.pending ?? 0);
  const user = account;
  const initials = account.merchant.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "RH";

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      {mobileNav && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setMobileNav(false)} />}
      <aside className={cn("dots-dark fixed inset-y-0 left-0 z-40 w-[248px] flex-col bg-night text-white lg:flex", mobileNav ? "flex" : "hidden")}>
        <div className="flex h-16 items-center px-5">
          <Link href="/dashboard">
            <Logo dark />
          </Link>
        </div>
        <button className="mx-3 mb-3 flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/10 bg-white/[.04] px-3 py-2 text-left transition hover:bg-white/[.07]">
          <span className="grid size-7 place-items-center rounded-lg bg-forest text-[11px] font-bold text-revive">{initials}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{account.merchant}</span>
            <span className="block text-[11px] text-white/45 capitalize">{account.plan} plan · {account.role}</span>
          </span>
          <ChevronsUpDown className="size-3.5 text-white/40" />
        </button>
        <nav className="thin-scroll flex-1 overflow-y-auto px-3 pb-4">
          {NAV.map((g) => (
            <div key={g.group} className="mt-4 first:mt-1">
              <div className="mb-1 px-2.5 text-[10px] font-semibold tracking-[0.14em] text-white/35 uppercase">{g.group}</div>
              {g.items.map((it) => {
                const active = isActive(it.href);
                return (
                  <Link
                    key={it.href}
                    href={it.href}
                    className={cn(
                      "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] transition [&_svg]:size-4",
                      active ? "bg-white/[.09] text-white" : "text-white/60 hover:bg-white/[.05] hover:text-white",
                    )}
                  >
                    {active && <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-r bg-revive" />}
                    <NavIcon icon={it.icon} active={active} />
                    <span className="flex-1">{it.label}</span>
                    {it.badge === "active" && !!k?.activeCount && <span className="num rounded-md bg-ember/90 px-1.5 text-[10px] font-semibold text-white">{k.activeCount}</span>}
                    {it.badge === "new" && <span className="rounded-md bg-revive/15 px-1.5 text-[10px] font-semibold text-revive">Live</span>}
                    {it.badge === "reviews" && !!pendingReviews && <span className="num rounded-md bg-amber px-1.5 text-[10px] font-semibold text-night">{pendingReviews}</span>}
                    {it.badge === "live" && isConnected && <span className="size-1.5 animate-pulse-dot rounded-full bg-revive" aria-hidden />}
                  </Link>
                );
              })}
            </div>
          ))}
          <div className="mt-4">
            <div className="mb-1 px-2.5 text-[10px] font-semibold tracking-[0.14em] text-white/35 uppercase">Help</div>
            <a href="/docs" target="_blank" rel="noopener" className="group flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] text-white/60 transition hover:bg-white/[.05] hover:text-white [&_svg]:size-4">
              <BookOpen className="text-white/45 group-hover:text-white/80" />
              <span className="flex-1">Docs</span>
              <ExternalLink className="!size-3 text-white/35" />
            </a>
          </div>
        </nav>
        <div className="border-t border-white/10 p-3">
          <div className="mb-2 rounded-xl bg-gradient-to-br from-forest to-[#16442c] p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-revive">
              <Sparkles className="size-3" /> Recovered · last 30 days
            </div>
            <div className="font-display mt-1 text-[30px] leading-none text-white num">{k ? usd(k.recovered / 100) : "$0"}</div>
            <div className="mt-1.5 text-[11px] text-white/60">{k ? `${Math.round(k.roi)}× your RetryHawk plan` : " "}</div>
          </div>
          <div className="relative">
            <button onClick={() => setUserMenu((o) => !o)} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-white/[.05]">
              <Avatar name={user.name} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px]">{user.name}</span>
                <span className="block truncate text-[11px] text-white/45">{user.email}</span>
              </span>
            </button>
            {userMenu && (
              <div className="absolute bottom-12 left-0 w-full animate-fade-up rounded-xl border border-white/10 bg-night-2 p-1 shadow-pop">
                <Link href="/dashboard/settings" className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-white/80 hover:bg-white/10" onClick={() => setUserMenu(false)}>
                  <Settings className="size-4" /> Account settings
                </Link>
                <Link href="/dashboard/integrations" className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-white/80 hover:bg-white/10" onClick={() => setUserMenu(false)}>
                  <Zap className="size-4" /> Connections
                </Link>
                <button
                  disabled={signingOut}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-white/80 hover:bg-white/10 disabled:opacity-60"
                  onClick={async () => {
                    setSigningOut(true);
                    await api("/api/auth/logout", { json: {} }).catch(() => null);
                    router.push("/login");
                    router.refresh();
                  }}
                >
                  {signingOut ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />} {signingOut ? "Signing out…" : "Sign out"}
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-paper/85 px-4 backdrop-blur-md sm:px-6">
          <button className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-ink hover:bg-ink/5 lg:hidden" onClick={() => setMobileNav(true)} aria-label="Open navigation">
            <Menu className="size-5" />
          </button>
          <button
            onClick={() => setPaletteOpen(true)}
            className="flex h-9 w-full max-w-[380px] cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 text-[13px] text-faint shadow-card transition hover:border-line-2"
          >
            <Search className="size-4" />
            <span className="flex-1 truncate text-left">Search customers, invoices…</span>
            <Kbd>⌘</Kbd>
            <Kbd>K</Kbd>
          </button>
          <div className="flex-1" />
          <LiveStatus />
          <span className="hidden shrink-0 items-center gap-1.5 text-[11px] whitespace-nowrap text-muted xl:inline-flex">
            <span className="size-2 animate-pulse-dot rounded-full bg-revive-2" /> Webhooks healthy
          </span>
          <span className="hidden xl:block">
            <Button variant="secondary" size="sm" className="shrink-0" icon={<BookOpen className="size-3.5" />} onClick={() => router.push("/")}>
            Site
          </Button>
          </span>
          <ThemeToggle />
          <button className="relative grid size-9 cursor-pointer place-items-center rounded-lg text-muted hover:bg-ink/5 hover:text-ink" onClick={() => router.push("/dashboard/audit")}>
            <Bell className="size-4" />
            <span className="absolute top-2 right-2 size-1.5 rounded-full bg-ember" />
          </button>
          {!setup && (
            <Button variant="primary" size="sm" className="shrink-0" icon={<Activity className="size-3.5" />} onClick={() => setSimOpen(true)} aria-label="Simulate failure">
              <span className="hidden md:inline">Simulate failure</span>
            </Button>
          )}
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {!setup && pathname !== "/dashboard/activity" && <PracticeBanner />}
          {!setup && <NewDataBar />}
          {connectedNote !== null && (
            <div className="mb-5 flex animate-fade-up items-center gap-3 rounded-2xl border border-forest/20 bg-mint px-4 py-3 text-[13px] text-forest">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-forest text-revive">✓</span>
              <span className="flex-1">
                <b>Stripe connected.</b>{" "}
                {connectedNote ? `We imported ${connectedNote} failed invoice${connectedNote === 1 ? "" : "s"} from the last 90 days and planned their recovery.` : "No failed invoices in the last 90 days. New failures will show up here as they happen."}
              </span>
              <button type="button" className="cursor-pointer text-[12px] underline" onClick={() => setConnectedNote(null)}>
                Dismiss
              </button>
            </div>
          )}
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} nav={NAV.flatMap((g) => g.items)} />
      <SimulateModal open={simOpen} onClose={() => setSimOpen(false)} />
    </div>
  );
}

/** Sidebar icon that turns into a spinner while its page is loading. */
function NavIcon({ icon, active }: { icon: ReactNode; active: boolean }) {
  const { pending } = useLinkStatus();
  return <span className={cn(active || pending ? "text-revive" : "text-white/45 group-hover:text-white/80")}>{pending ? <Loader2 className="animate-spin" /> : icon}</span>;
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5 text-xs text-muted">{eyebrow}</div>}
        <h1 className="font-display text-[34px] leading-[1.05] tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-[13px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
