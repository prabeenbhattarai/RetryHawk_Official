import Link from "next/link";
import { Logo } from "@/components/app/logo";
import { ThemeToggle } from "@/components/theme";
import { DOCS, DOC_GROUPS } from "./content";
import { DocsNav } from "./nav";

// Public docs: readable before signing up, opened in a new tab from the dashboard.
export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const groups = DOC_GROUPS.map((name) => ({ name, docs: DOCS.filter((d) => d.group === name).map((d) => ({ slug: d.slug, title: d.title })) }));
  return (
    <div className="min-h-screen bg-paper">
      <header className="sticky top-0 z-20 border-b border-line bg-paper/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1240px] items-center gap-4 px-5">
          <Link href="/docs" className="flex items-center gap-2">
            <Logo />
            <span className="rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-semibold text-muted">Docs</span>
          </Link>
          <span className="flex-1" />
          <ThemeToggle />
          <Link href="/" className="hidden text-[14px] text-ink-2 hover:text-ink sm:block">
            Website
          </Link>
          <Link href="/dashboard" className="inline-flex h-9 items-center rounded-full bg-ink px-4 text-[13px] font-semibold text-paper hover:bg-forest">
            Open dashboard
          </Link>
        </div>
      </header>
      <div className="mx-auto grid max-w-[1240px] gap-10 px-5 py-10 lg:grid-cols-[240px_1fr]">
        <aside className="lg:sticky lg:top-24 lg:h-[calc(100vh-7rem)] lg:overflow-y-auto">
          <DocsNav groups={groups} />
        </aside>
        <main className="min-w-0 max-w-[760px]">{children}</main>
      </div>
    </div>
  );
}
