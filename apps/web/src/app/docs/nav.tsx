"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/cn";

export function DocsNav({ groups }: { groups: { name: string; docs: { slug: string; title: string }[] }[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Docs" className="space-y-6">
      {groups.map((g) => (
        <div key={g.name}>
          <div className="mb-1.5 px-3 text-[11px] font-bold tracking-[0.14em] text-faint uppercase">{g.name}</div>
          <ul className="space-y-0.5">
            {g.docs.map((d) => {
              const href = d.slug ? `/docs/${d.slug}` : "/docs";
              const active = path === href;
              return (
                <li key={d.slug}>
                  <Link href={href} className={cn("block rounded-lg px-3 py-1.5 text-[14px] transition", active ? "bg-ink font-medium text-paper" : "text-ink-2 hover:bg-paper-2")}>
                    {d.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
