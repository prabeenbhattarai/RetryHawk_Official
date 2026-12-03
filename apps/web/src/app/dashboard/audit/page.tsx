"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { Avatar, Badge, Card, Input, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/client";
import { ago } from "@/lib/format";
import type { AuditLog } from "@/lib/types";

const tone = (a: string) =>
  a.includes("failed") || a.includes("cancel") || a.includes("disconnect") ? "red" : a.includes("connected") || a.includes("verified") || a.includes("recovered") ? "green" : a.includes("updated") || a.includes("paused") ? "amber" : "neutral";

export default function AuditPage() {
  const { data } = useApi<AuditLog[]>("/api/audit");
  const [q, setQ] = useState("");
  const list = useMemo(() => (data ?? []).filter((l) => !q || `${l.actor} ${l.action} ${l.entity} ${l.entityId} ${l.meta}`.toLowerCase().includes(q.toLowerCase())), [data, q]);

  return (
    <div className="mx-auto max-w-[1100px]">
      <PageHeader
        title="Audit log"
        subtitle="Every retry, message, setting change and integration event, whether made by a teammate or by the recovery engine."
        actions={
          <div className="relative w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-faint" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by actor, action, entity…" className="pl-8" />
          </div>
        }
      />
      <Card className="overflow-hidden">
        <ul className="divide-y divide-line">
          {!data && Array.from({ length: 8 }).map((_, i) => <li key={i} className="p-4"><Skeleton className="h-6" /></li>)}
          {list.map((l) => (
            <li key={l.id} className="flex items-center gap-4 px-5 py-3 hover:bg-paper/50">
              {["Engine", "System"].includes(l.actor) ? (
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-night text-[10px] font-bold text-revive">{l.actor[0]}</span>
              ) : (
                <Avatar name={l.actor} size={28} />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="font-medium">{l.actor}</span>
                  <Badge tone={tone(l.action)}>
                    <span className="font-mono">{l.action}</span>
                  </Badge>
                  <span className="text-muted">
                    {l.entity} <span className="font-mono text-[11px]">{l.entityId}</span>
                  </span>
                </div>
                {l.meta && <div className="mt-0.5 truncate text-xs text-muted">{l.meta}</div>}
              </div>
              <span className="shrink-0 text-xs text-faint" title={new Date(l.at).toLocaleString()}>
                {ago(l.at)}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
