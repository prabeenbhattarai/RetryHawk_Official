import Link from "next/link";
import { Logo } from "@/components/app/logo";
import { ThemeToggle } from "@/components/theme";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.05fr]">
      <div className="flex flex-col px-8 py-8 sm:px-14">
        <div className="flex items-center justify-between">
          <Link href="/">
            <Logo />
          </Link>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center">
          <div className="w-full max-w-[400px] animate-fade-up">{children}</div>
        </div>
        <p className="text-[11px] text-faint">Protected by 2FA · SOC 2 in progress · We never store card data</p>
      </div>
      <div className="dots-dark relative hidden overflow-hidden bg-night p-14 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -top-32 -right-32 size-[480px] rounded-full bg-revive/15 blur-3xl" />
        <div className="relative text-xs font-medium text-revive">RetryHawk for subscription businesses</div>
        <div className="relative">
          <div className="font-display text-[56px] leading-[0.98] tracking-tight">
            &ldquo;We got back <span className="accent-dark">$11,400</span> in the first month. We had no idea we were losing that much.&rdquo;
          </div>
          <div className="mt-6 flex items-center gap-3 text-sm">
            <span className="grid size-10 place-items-center rounded-full bg-forest font-semibold text-revive">JM</span>
            <div>
              <div className="font-medium">Jess M.</div>
              <div className="text-white/50">Founder, a B2B SaaS on Stripe · $68k MRR</div>
            </div>
          </div>
        </div>
        <div className="relative grid grid-cols-3 gap-4 border-t border-white/10 pt-6">
          {[
            ["62%", "avg. recovery rate"],
            ["4.1 days", "median time to recover"],
            ["38×", "average ROI"],
          ].map(([v, l]) => (
            <div key={l}>
              <div className="font-display text-3xl text-white">{v}</div>
              <div className="text-xs text-white/50">{l}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
