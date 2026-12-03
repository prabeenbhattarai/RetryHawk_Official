"use client";

import { CornerDownLeft, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { money } from "@/lib/format";
import type { PaymentStatus } from "@/lib/types";
import { Avatar, StatusPill, cn } from "@/components/ui";

type Hit = { id: string; name: string; email: string; status: PaymentStatus; amount: number; currency: string };

export function CommandPalette({ open, onClose, nav }: { open: boolean; onClose: () => void; nav: { href: string; label: string; icon: ReactNode }[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  useEffect(() => {
    if (!q.trim()) {
      setHits([]);
      return;
    }
    const t = setTimeout(async () => {
      const r = await api<{ payments: Hit[] }>(`/api/search?q=${encodeURIComponent(q)}`).catch(() => ({ payments: [] }));
      setHits(r.payments);
    }, 120);
    return () => clearTimeout(t);
  }, [q]);

  const pages = useMemo(() => nav.filter((n) => n.label.toLowerCase().includes(q.toLowerCase())), [nav, q]);
  const actions = useMemo(
    () =>
      [
        { label: "Create a new sequence", href: "/dashboard/sequences?new=1" },
        { label: "Run the flow simulator", href: "/dashboard/simulator" },
        { label: "Export failed payments (CSV)", href: "/api/reports/export" },
        { label: "Open a customer card-update page", href: "/dashboard/payments?status=active" },
      ].filter((a) => a.label.toLowerCase().includes(q.toLowerCase())),
    [q],
  );
  const items = [
    ...hits.map((h) => ({ key: h.id, go: () => router.push(`/dashboard/payments/${h.id}`) })),
    ...pages.map((p) => ({ key: p.href, go: () => router.push(p.href) })),
    ...actions.map((a) => ({ key: a.href, go: () => (a.href.startsWith("/api") ? (window.location.href = a.href) : router.push(a.href)) })),
  ];

  if (!open || typeof document === "undefined") return null;
  const run = (i: number) => {
    items[i]?.go();
    onClose();
  };
  let n = -1;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className="w-full max-w-xl animate-fade-up overflow-hidden rounded-2xl border border-line bg-surface shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="size-4 text-muted" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIdx((i) => Math.min(items.length - 1, i + 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setIdx((i) => Math.max(0, i - 1));
              }
              if (e.key === "Enter") run(idx);
            }}
            placeholder="Search customers, invoices, or jump to…"
            className="h-13 flex-1 bg-transparent py-4 text-[15px] outline-none placeholder:text-faint"
          />
        </div>
        <div className="thin-scroll max-h-[50vh] overflow-y-auto p-2">
          {hits.length > 0 && <Group label="Failed payments" />}
          {hits.map((h) => {
            const i = ++n;
            return (
              <Row key={h.id} active={idx === i} onHover={() => setIdx(i)} onClick={() => run(i)}>
                <Avatar name={h.name} size={24} />
                <span className="flex-1 truncate">
                  {h.name} <span className="text-faint">· {h.email}</span>
                </span>
                <span className="num text-xs text-muted">{money(h.amount, h.currency)}</span>
                <StatusPill status={h.status} />
              </Row>
            );
          })}
          {pages.length > 0 && <Group label="Pages" />}
          {pages.map((p) => {
            const i = ++n;
            return (
              <Row key={p.href} active={idx === i} onHover={() => setIdx(i)} onClick={() => run(i)}>
                <span className="text-muted [&_svg]:size-4">{p.icon}</span>
                <span className="flex-1">{p.label}</span>
              </Row>
            );
          })}
          {actions.length > 0 && <Group label="Actions" />}
          {actions.map((a) => {
            const i = ++n;
            return (
              <Row key={a.href} active={idx === i} onHover={() => setIdx(i)} onClick={() => run(i)}>
                <span className="size-4 rounded bg-revive" />
                <span className="flex-1">{a.label}</span>
              </Row>
            );
          })}
          {items.length === 0 && <div className="px-3 py-10 text-center text-sm text-muted">No results for “{q}”</div>}
        </div>
        <div className="flex items-center gap-3 border-t border-line bg-paper/60 px-4 py-2 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1">
            <CornerDownLeft className="size-3" /> open
          </span>
          <span>↑↓ navigate</span>
          <span>esc close</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const Group = ({ label }: { label: string }) => <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold tracking-[0.12em] text-faint uppercase">{label}</div>;
function Row({ children, active, onClick, onHover }: { children: ReactNode; active: boolean; onClick: () => void; onHover: () => void }) {
  return (
    <button onMouseEnter={onHover} onClick={onClick} className={cn("flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px]", active ? "bg-paper-2" : "")}>
      {children}
    </button>
  );
}
