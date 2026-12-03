"use client";

import { Check, Copy, Eye, KeyRound, Plus, RotateCw, Webhook } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, Card, CardHeader, Drawer, Field, Input, Modal, Segmented, Select, Skeleton, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, useApi } from "@/lib/client";
import { ago, dateTime } from "@/lib/format";
import type { Settings, WebhookEvent } from "@/lib/types";

const STATUS_TONE = { processed: "green", failed: "red", duplicate: "neutral", queued: "amber", ignored: "neutral" } as const;

export default function DevelopersPage() {
  const [tab, setTab] = useState<"events" | "keys" | "outgoing">("events");
  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader
        title="Developers"
        subtitle="Inspect every webhook we receive, replay events, and manage API keys for the RetryHawk API."
        actions={<Segmented size="md" value={tab} onChange={setTab} options={[{ value: "events", label: "Webhook events" }, { value: "keys", label: "API keys" }, { value: "outgoing", label: "Outgoing webhooks" }]} />}
      />
      {tab === "events" && <Events />}
      {tab === "keys" && <Keys />}
      {tab === "outgoing" && <Outgoing />}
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

function Keys() {
  const { data, setData } = useApi<Settings>("/api/settings");
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function create() {
    if (!data) return;
    const secret = "rv_test_" + Array.from({ length: 28 }, () => "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 56)]).join("");
    const apiKeys = [...data.apiKeys, { id: "key_" + Date.now(), name: name || "Untitled key", prefix: secret.slice(0, 12), createdAt: new Date().toISOString(), mode: "test" as const }];
    const r = await api<Settings>("/api/settings", { method: "PATCH", json: { apiKeys } });
    setData(r);
    setCreated(secret);
  }
  async function revoke(id: string) {
    if (!data) return;
    const r = await api<Settings>("/api/settings", { method: "PATCH", json: { apiKeys: data.apiKeys.filter((k) => k.id !== id) } });
    setData(r);
    toast({ kind: "success", title: "Key revoked" });
  }

  return (
    <Card>
      <CardHeader
        title="API keys"
        subtitle="Use these to call the RetryHawk API from your backend. Keys are shown once."
        action={
          <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => { setOpen(true); setCreated(null); setName(""); }}>
            Create key
          </Button>
        }
      />
      <ul className="divide-y divide-line border-t border-line">
        {data?.apiKeys.map((k) => (
          <li key={k.id} className="flex items-center gap-4 px-5 py-3">
            <span className="grid size-8 place-items-center rounded-lg bg-paper-2 text-muted">
              <KeyRound className="size-4" />
            </span>
            <div className="flex-1">
              <div className="flex items-center gap-2 text-[13px] font-medium">
                {k.name} <Badge tone={k.mode === "live" ? "green" : "amber"}>{k.mode}</Badge>
              </div>
              <div className="font-mono text-[11px] text-muted">{k.prefix}••••••••••••</div>
            </div>
            <div className="text-right text-xs text-muted">
              <div>Created {ago(k.createdAt)}</div>
              <div>{k.lastUsed ? `Used ${ago(k.lastUsed)}` : "Never used"}</div>
            </div>
            <Button size="xs" variant="danger" onClick={() => revoke(k.id)}>
              Revoke
            </Button>
          </li>
        ))}
      </ul>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={created ? "Copy your secret key" : "Create API key"}
        subtitle={created ? "You won't be able to see it again." : "Test-mode keys only work against test data."}
        footer={created ? <Button onClick={() => setOpen(false)}>Done</Button> : <><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={create}>Create</Button></>}
      >
        {created ? (
          <div className="flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2.5 font-mono text-xs">
            <span className="flex-1 break-all">{created}</span>
            <button className="cursor-pointer" onClick={() => { navigator.clipboard.writeText(created); setCopied(true); }}>
              {copied ? <Check className="size-4 text-forest" /> : <Copy className="size-4 text-muted" />}
            </button>
          </div>
        ) : (
          <Field label="Name">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Backend server" />
          </Field>
        )}
      </Modal>
    </Card>
  );
}

function Outgoing() {
  const toast = useToast();
  const [url, setUrl] = useState("https://api.northwind.io/hooks/retryhawk");
  const events = ["payment.failed", "payment.recovered", "payment.lost", "retry.attempted", "message.sent", "card.expiring", "sequence.completed"];
  const [sel, setSel] = useState<Set<string>>(new Set(["payment.recovered", "payment.lost"]));
  return (
    <Card>
      <CardHeader title="Outgoing webhooks" subtitle="Get notified in your own systems when recovery events happen. Signed with HMAC-SHA256." />
      <div className="grid gap-6 px-5 pb-5 md:grid-cols-2">
        <div className="space-y-4">
          <Field label="Endpoint URL">
            <Input value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
          <Field label="Signing secret">
            <Input readOnly value="whsec_••••••••••••••••Qx9" className="font-mono text-xs" />
          </Field>
          <div className="flex gap-2">
            <Button onClick={() => toast({ kind: "success", title: "Endpoint saved" })}>Save endpoint</Button>
            <Button variant="secondary" onClick={() => toast({ kind: "success", title: "Test event delivered", body: "200 OK in 182ms" })}>
              Send test event
            </Button>
          </div>
        </div>
        <div>
          <div className="mb-2 text-xs font-medium">Events to send</div>
          <div className="space-y-1.5">
            {events.map((e) => (
              <label key={e} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-paper">
                <input type="checkbox" className="accent-forest" checked={sel.has(e)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(e)) n.delete(e); else n.add(e); return n; })} />
                <span className="font-mono text-xs">{e}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}
