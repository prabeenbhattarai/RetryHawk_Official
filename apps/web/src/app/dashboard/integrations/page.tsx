"use client";

import { Check, Copy, ExternalLink, Lock, Plug } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, Card, Field, Input, Modal, ProviderMark, Segmented, Skeleton, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, notifyChange, useApi } from "@/lib/client";
import { openStripeConnect } from "@/lib/stripe-connect";
import { ago } from "@/lib/format";
import type { Integration } from "@/lib/types";

const CATS: { value: "all" | Integration["category"]; label: string }[] = [
  { value: "all", label: "All" },
  { value: "billing", label: "Billing" },
  { value: "messaging", label: "Messaging" },
  { value: "alerts", label: "Alerts" },
  { value: "crm", label: "CRM" },
  { value: "support", label: "Support" },
  { value: "analytics", label: "Analytics" },
  { value: "automation", label: "Automation" },
];
const OAUTH = new Set(["stripe", "paypal", "slack", "hubspot", "salesforce", "intercom", "zendesk", "teams", "discord", "attio", "zapier", "make"]);

export default function IntegrationsPage() {
  const { data, setData, reload } = useApi<Integration[]>("/api/integrations");
  const toast = useToast();
  const [cat, setCat] = useState<(typeof CATS)[number]["value"]>("all");
  const [target, setTarget] = useState<Integration | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState("");
  const [copied, setCopied] = useState(false);

  const list = useMemo(() => (data ?? []).filter((i) => cat === "all" || i.category === cat), [data, cat]);
  const connected = (data ?? []).filter((i) => i.status === "connected");

  async function toggle(i: Integration, connect: boolean) {
    if (i.id === "stripe" && connect) {
      setBusy(true);
      openStripeConnect({
        onResult: (r) => {
          setBusy(false);
          setTarget(null);
          reload();
          notifyChange();
          if (r.ok) toast({ kind: "success", title: "Stripe connected", body: `${r.imported} failed invoice${r.imported === 1 ? "" : "s"} imported from the last 90 days.` });
          else toast({ kind: "info", title: r.error });
        },
        onClosed: () => {
          setBusy(false);
          reload();
        },
      });
      return;
    }
    setBusy(true);
    try {
      const r = await api<Integration>(`/api/integrations/${i.id}`, { json: { connect } });
      setData((d) => d?.map((x) => (x.id === r.id ? r : x)));
      if (i.id === "stripe") notifyChange(); // the dashboard asks to connect again
      toast({ kind: "success", title: connect ? `${i.name} connected` : `${i.name} disconnected`, body: connect && i.category === "billing" ? "Backfilling the last 90 days of failed invoices…" : undefined });
      setTarget(null);
      setKey("");
    } catch (e) {
      toast({ kind: "info", title: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const webhookUrl = target ? `https://hooks.retryhawk.app/v1/${target.id}/wh_9fK2xQ` : "";

  return (
    <div className="mx-auto max-w-[1360px]">
      <PageHeader title="Integrations" subtitle="Connect billing providers, messaging channels and the tools your team already uses. One recovery engine, any provider." />

      <Card className="mb-5 flex flex-wrap items-center gap-4 p-4">
        <span className="grid size-10 place-items-center rounded-xl bg-mint text-forest">
          <Plug className="size-5" />
        </span>
        <div className="flex-1">
          <div className="text-[13px] font-semibold">{connected.length} connected</div>
          <div className="text-xs text-muted">{connected.map((c) => c.name).join(" · ") || "Nothing yet"}</div>
        </div>
        <div className="flex -space-x-2">
          {connected.map((c) => (
            <span key={c.id} className="rounded-lg ring-2 ring-surface">
              <ProviderMark name={c.name} color={c.accent} size={30} />
            </span>
          ))}
        </div>
      </Card>

      <div className="mb-4">
        <Segmented value={cat} onChange={setCat} options={CATS.map((c) => ({ ...c, count: c.value === "all" ? data?.length : data?.filter((i) => i.category === c.value).length }))} />
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {!data && Array.from({ length: 9 }).map((_, i) => <Skeleton key={i} className="h-40" />)}
        {list.map((i) => (
          <Card key={i.id} className={cn("flex flex-col p-4 transition hover:shadow-pop", i.status === "connected" && "border-forest/25")}>
            <div className="flex items-start gap-3">
              <ProviderMark name={i.name} color={i.accent} size={38} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[14px] font-semibold">{i.name}</span>
                  {i.status === "connected" && (
                    <Badge tone="green" dot>
                      Connected
                    </Badge>
                  )}
                  {i.status === "coming_soon" && <Badge tone="neutral">Soon</Badge>}
                </div>
                <div className="text-[11px] text-faint capitalize">
                  {i.category}
                  {i.region && ` · ${i.region}`}
                </div>
              </div>
            </div>
            <p className="mt-3 flex-1 text-xs leading-relaxed text-muted">{i.description}</p>
            {i.status === "connected" && i.account && (
              <div className="mt-3 rounded-lg bg-paper px-2.5 py-1.5 font-mono text-[10px] text-ink-2">
                {i.account}
                {i.connectedAt && <span className="text-faint"> · {ago(i.connectedAt)}</span>}
              </div>
            )}
            <div className="mt-3 flex gap-2">
              {i.status === "connected" ? (
                <>
                  <Button size="sm" variant="secondary" className="flex-1" onClick={() => setTarget(i)}>
                    Manage
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => toggle(i, false)}>
                    Disconnect
                  </Button>
                </>
              ) : i.status === "coming_soon" ? (
                <Button size="sm" variant="secondary" className="flex-1" onClick={() => toast({ kind: "success", title: `You're on the ${i.name} waitlist` })}>
                  Join waitlist
                </Button>
              ) : (
                <Button size="sm" variant="primary" className="flex-1" onClick={() => setTarget(i)}>
                  Connect
                </Button>
              )}
            </div>
          </Card>
        ))}
      </div>

      <Modal
        open={!!target}
        onClose={() => setTarget(null)}
        title={target ? (target.status === "connected" ? `Manage ${target.name}` : `Connect ${target.name}`) : ""}
        subtitle={target?.description}
        footer={
          target && (
            <>
              <Button variant="ghost" onClick={() => setTarget(null)}>
                Close
              </Button>
              {target.status !== "connected" && (
                <Button loading={busy} onClick={() => toggle(target, true)} icon={OAUTH.has(target.id) ? <ExternalLink className="size-3.5" /> : <Lock className="size-3.5" />}>
                  {OAUTH.has(target.id) ? `Authorize with ${target.name}` : "Save & verify"}
                </Button>
              )}
            </>
          )
        }
      >
        {target && (
          <div className="space-y-4">
            {target.status !== "connected" && OAUTH.has(target.id) && (
              <div className="rounded-xl bg-paper p-4 text-xs text-ink-2">
                You&apos;ll be redirected to {target.name} to approve access. RetryHawk requests the minimum scopes needed:
                <ul className="mt-2 space-y-1 text-muted">
                  {(target.category === "billing" ? ["Read invoices, customers & payment methods", "Retry invoice payments", "Create billing-portal sessions"] : ["Post messages to a channel you choose", "Read channel list"]).map((s) => (
                    <li key={s} className="flex items-center gap-1.5">
                      <Check className="size-3 text-forest" /> {s}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {target.status !== "connected" && !OAUTH.has(target.id) && (
              <Field label="API key" hint="Encrypted at rest with KMS">
                <Input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={`${target.id}_live_…`} />
              </Field>
            )}
            {target.category === "billing" && (
              <Field label="Webhook endpoint" hint="Add this in your provider dashboard">
                <div className="flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2 font-mono text-[11px]">
                  <span className="flex-1 truncate">{webhookUrl}</span>
                  <button
                    className="cursor-pointer text-muted hover:text-ink"
                    onClick={() => {
                      navigator.clipboard.writeText(webhookUrl);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? <Check className="size-3.5 text-forest" /> : <Copy className="size-3.5" />}
                  </button>
                </div>
              </Field>
            )}
            {target.status === "connected" && (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg bg-paper p-3">
                  <div className="text-muted">Account</div>
                  <div className="mt-1 font-mono text-[11px]">{target.account}</div>
                </div>
                <div className="rounded-lg bg-paper p-3">
                  <div className="text-muted">Status</div>
                  <div className="mt-1 flex items-center gap-1.5 font-medium text-forest">
                    <span className="size-1.5 animate-pulse-dot rounded-full bg-revive-2" /> Healthy · last event 2m ago
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
