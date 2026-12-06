"use client";

import { Eye, RotateCw, Webhook } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, Card, Drawer, Select, Skeleton, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, useApi } from "@/lib/client";
import { ago, dateTime } from "@/lib/format";
import type { WebhookEvent } from "@/lib/types";

const STATUS_TONE = { processed: "green", failed: "red", duplicate: "neutral", queued: "amber", ignored: "neutral" } as const;

// API keys and outgoing webhooks will return here once the public API and event
// delivery exist; until then this page only shows what's real.
export default function DevelopersPage() {
  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        title="Developers"
        subtitle="Every webhook Stripe sends RetryHawk for your connected account: what arrived, how it was handled, and the full event. Replay one if processing failed."
      />
      <Events />
    </div>
  );
}

function Events() {
  const { data, setData } = useApi<WebhookEvent[]>("/api/webhooks");
  const toast = useToast();
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState<WebhookEvent | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const list = useMemo(() => (data ?? []).filter((w) => status === "all" || w.status === status), [data, status]);
  const stats = useMemo(() => {
    const d = data ?? [];
    const lat = d.filter((w) => w.status === "processed").map((w) => w.latencyMs).sort((a, b) => a - b);
    return { total: d.length, failed: d.filter((w) => w.status === "failed").length, dupes: d.filter((w) => w.status === "duplicate").length, p50: lat[Math.floor(lat.length / 2)] ?? 0, p95: lat[Math.floor(lat.length * 0.95)] ?? 0 };
  }, [data]);

  async function replay(w: WebhookEvent) {
    setBusy(w.id);
    const r = await api<WebhookEvent>(`/api/webhooks/${w.id}/replay`, { json: {} });
    setData((d) => [r, ...(d ?? [])]);
    setBusy(null);
    toast({ kind: r.status === "processed" ? "success" : "info", title: r.status === "duplicate" ? "Replayed and ignored as a duplicate" : "Replayed and processed", body: r.status === "duplicate" ? "Idempotency check matched the original event ID." : undefined });
  }

  return (
    <>
      <div className="mb-4 grid gap-4 md:grid-cols-4">
        {[
          ["Events received", String(stats.total)],
          ["Latency p50 / p95", `${stats.p50}ms / ${stats.p95}ms`],
          ["Duplicates ignored", String(stats.dupes)],
          ["Failed (signature/parse)", String(stats.failed)],
        ].map(([l, v]) => (
          <Card key={l} className="p-4">
            <div className="text-xs text-muted">{l}</div>
            <div className="mt-2 font-display text-[26px] leading-none num">{data ? v : <Skeleton className="h-7 w-20" />}</div>
          </Card>
        ))}
      </div>
      <Card className="overflow-hidden">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <Webhook className="size-4 text-muted" />
          <span className="font-mono text-xs text-ink-2">POST https://hooks.retryhawk.app/v1/stripe/wh_9fK2xQ</span>
          <div className="flex-1" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-8 w-40 text-xs">
            <option value="all">All statuses</option>
            <option value="processed">Processed</option>
            <option value="duplicate">Duplicate</option>
            <option value="failed">Failed</option>
          </Select>
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] tracking-wide text-faint uppercase">
              <th className="py-2.5 pl-4 font-medium">Event</th>
              <th className="py-2.5 font-medium">Event ID</th>
              <th className="py-2.5 font-medium">Status</th>
              <th className="py-2.5 text-right font-medium">Latency</th>
              <th className="py-2.5 text-right font-medium">Received</th>
              <th className="py-2.5 pr-4" />
            </tr>
          </thead>
          <tbody>
            {!data && Array.from({ length: 8 }).map((_, i) => <tr key={i}><td colSpan={6} className="px-4 py-2.5"><Skeleton className="h-5" /></td></tr>)}
            {list.slice(0, 80).map((w) => (
              <tr key={w.id} className="border-b border-line last:border-0 hover:bg-paper/50">
                <td className="py-2 pl-4">
                  <span className="inline-flex items-center gap-2">
                    <span className="size-1.5 rounded-full bg-[#635bff]" />
                    <span className="font-mono text-xs">{w.type}</span>
                  </span>
                </td>
                <td className="py-2 font-mono text-[11px] text-muted">{w.externalId}</td>
                <td className="py-2">
                  <Badge tone={STATUS_TONE[w.status]} dot>
                    {w.status}
                  </Badge>
                </td>
                <td className="num py-2 text-right text-xs text-muted">{w.latencyMs}ms</td>
                <td className="py-2 text-right text-xs text-muted" title={dateTime(w.receivedAt)}>
                  {ago(w.receivedAt)}
                </td>
                <td className="py-2 pr-4 text-right">
                  <div className="flex justify-end gap-1">
                    <Button size="xs" variant="ghost" icon={<Eye className="size-3" />} onClick={() => setOpen(w)}>
                      View
                    </Button>
                    <Button size="xs" variant="secondary" icon={<RotateCw className="size-3" />} loading={busy === w.id} onClick={() => replay(w)}>
                      Replay
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Drawer open={!!open} onClose={() => setOpen(null)} title={<span className="font-mono text-sm">{open?.type}</span>}>
        {open && (
          <div className="space-y-4 p-5">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <Info label="Event ID" value={open.externalId} mono />
              <Info label="Status" value={open.status} />
              <Info label="Received" value={new Date(open.receivedAt).toLocaleString()} />
              <Info label="Processing latency" value={`${open.latencyMs}ms`} />
            </div>
            {open.paymentId && (
              <Link href={`/dashboard/payments/${open.paymentId}`} className="block rounded-lg bg-mint px-3 py-2 text-xs font-medium text-forest hover:underline">
                Linked failed payment → {open.paymentId}
              </Link>
            )}
            <div>
              <div className="mb-1.5 text-xs font-medium">Raw payload</div>
              <pre className="thin-scroll max-h-[60vh] overflow-auto rounded-xl bg-night p-4 font-mono text-[11px] leading-relaxed text-revive">{JSON.stringify(open.payload, null, 2)}</pre>
            </div>
          </div>
        )}
      </Drawer>
    </>
  );
}

const Info = ({ label, value, mono }: { label: string; value: string; mono?: boolean }) => (
  <div className="rounded-lg bg-paper p-3">
    <div className="text-muted">{label}</div>
    <div className={cn("mt-1 truncate", mono && "font-mono text-[11px]")}>{value}</div>
  </div>
);
