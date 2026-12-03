"use client";

import { Plus, Route } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { STEP_COLOR, STEP_ICON } from "@/components/app/timeline";
import { Badge, Button, Card, CategoryBadge, Field, Input, Modal, Skeleton, Switch, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, useApi } from "@/lib/client";
import { ago, pct, usd } from "@/lib/format";
import type { Sequence } from "@/lib/types";

export default function Page() {
  return (
    <Suspense>
      <SequencesPage />
    </Suspense>
  );
}

function SequencesPage() {
  const { data, setData } = useApi<Sequence[]>("/api/sequences");
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (sp.get("new")) setOpen(true);
  }, [sp]);

  async function toggle(s: Sequence, active: boolean) {
    setData((d) => d?.map((x) => (x.id === s.id ? { ...x, active } : x)));
    await api(`/api/sequences/${s.id}`, { method: "PUT", json: { ...s, active } });
    toast({ kind: "success", title: `${s.name} ${active ? "activated" : "paused"}` });
  }

  async function create() {
    setBusy(true);
    const s = await api<Sequence>("/api/sequences", { json: { name: name || "Untitled sequence" } });
    router.push(`/dashboard/sequences/${s.id}`);
  }

  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        title="Recovery sequences"
        subtitle="Each failed payment is routed to the first active sequence whose rules match its decline type and amount. Edit timing, channels and copy for each."
        actions={
          <Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
            New sequence
          </Button>
        }
      />

      <div className="mb-4 flex items-center gap-3 rounded-2xl border border-dashed border-line-2 bg-surface/60 px-5 py-3 text-xs text-muted">
        <Route className="size-4 text-forest" />
        <span>
          <b className="text-ink">Routing order:</b> High-value (if active) → match by decline category → default sequence. Hard, fraud and SCA declines never get blind retries. Their retry steps are skipped automatically.
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {!data && Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-64" />)}
        {data?.map((s) => {
          const max = Math.max(...s.steps.map((x) => x.day), 14);
          const rate = s.stats.enrolled ? s.stats.recovered / s.stats.enrolled : 0;
          return (
            <Card key={s.id} className={cn("group transition hover:border-line-2 hover:shadow-pop", !s.active && "opacity-80")}>
              <div className="flex items-start gap-4 p-5 pb-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/dashboard/sequences/${s.id}`} className="text-[15px] font-semibold tracking-tight hover:underline">
                      {s.name}
                    </Link>
                    {s.isDefault && <Badge tone="dark">Default</Badge>}
                    {!s.active && <Badge>Paused</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted">{s.description}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {s.appliesTo.map((c) => (
                      <CategoryBadge key={c} category={c} />
                    ))}
                    {s.minAmount && <Badge tone="iris">≥ {usd(s.minAmount / 100)}</Badge>}
                  </div>
                </div>
                <Switch checked={s.active} onChange={(v) => toggle(s, v)} />
              </div>

              {/* Day ruler */}
              <Link href={`/dashboard/sequences/${s.id}`} className="block px-5">
                <div className="relative h-14 rounded-xl bg-paper">
                  <div className="absolute top-1/2 right-4 left-4 h-px bg-line-2" />
                  {s.steps.map((st, i) => {
                    const sameDay = s.steps.filter((x, j) => x.day === st.day && j < i).length;
                    return (
                      <span
                        key={st.id}
                        title={`Day ${st.day} · ${st.label}`}
                        className={cn("absolute grid size-6 -translate-x-1/2 place-items-center rounded-md ring-2 ring-paper [&_svg]:size-3", STEP_COLOR[st.type])}
                        style={{ left: `calc(16px + (100% - 32px) * ${st.day / max})`, top: sameDay ? 2 : 16 + (sameDay ? 0 : 0) }}
                      >
                        {STEP_ICON[st.type]}
                      </span>
                    );
                  })}
                  <span className="absolute bottom-0.5 left-4 text-[9px] text-faint">Day 0</span>
                  <span className="absolute right-4 bottom-0.5 text-[9px] text-faint">Day {max}</span>
                </div>
              </Link>

              <div className="mt-4 grid grid-cols-4 border-t border-line text-center">
                <Stat label="Steps" value={String(s.steps.length)} />
                <Stat label="Enrolled" value={String(s.stats.enrolled)} />
                <Stat label="Recovery" value={pct(rate, 0)} />
                <Stat label="Recovered" value={usd(s.stats.recoveredAmount / 100, true)} />
              </div>
              <div className="flex items-center justify-between border-t border-line px-5 py-2.5 text-[11px] text-faint">
                <span>
                  Ends with: <span className="text-ink-2">{s.endAction === "cancel" ? "Cancel subscription" : s.endAction === "pause" ? "Pause subscription" : "Mark unpaid"}</span>
                </span>
                <span>Edited {ago(s.updatedAt)}</span>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New sequence"
        subtitle="Starts with a friendly email and one smart retry. You can change it from there."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={busy} onClick={create}>
              Create & edit
            </Button>
          </>
        }
      >
        <Field label="Name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Annual plans, gentle" onKeyDown={(e) => e.key === "Enter" && create()} />
        </Field>
      </Modal>
    </div>
  );
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="border-r border-line py-3 last:border-0">
    <div className="text-[15px] font-semibold num">{value}</div>
    <div className="text-[10px] tracking-wide text-faint uppercase">{label}</div>
  </div>
);
