"use client";

import { Globe, Mail, MessageCircle, MessageSquare, Monitor, Plus, Save, Send, Smartphone } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PageHeader } from "@/components/app/shell";
import { Badge, Button, Card, Field, Input, Modal, Segmented, Select, Skeleton, Textarea, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, useApi } from "@/lib/client";
import { ago, pct } from "@/lib/format";
import type { Template } from "@/lib/types";

const VARS = ["customer.first_name", "amount", "plan_name", "update_link", "card.last4", "merchant.name", "pause_date", "short_link", "card.exp"];
const SAMPLE: Record<string, string> = {
  "customer.first_name": "Olivia",
  amount: "$49.00",
  plan_name: "Pro",
  update_link: "#",
  "card.last4": "4242",
  "merchant.name": "Northwind",
  pause_date: "December 16",
  short_link: "nwnd.co/u/8Fk2",
  "card.exp": "12/26",
};
const CH_ICON: Record<Template["channel"], ReactNode> = { email: <Mail />, sms: <MessageSquare />, whatsapp: <MessageCircle /> };
const LOCALES: Record<string, string> = { en: "English", es: "Español", de: "Deutsch", fr: "Français", pt: "Português", hi: "हिन्दी", ja: "日本語" };

const fill = (s: string) => s.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => SAMPLE[k] ?? `{{${k}}}`);

export default function Page() {
  return (
    <Suspense>
      <TemplatesPage />
    </Suspense>
  );
}

function TemplatesPage() {
  const { data, setData } = useApi<Template[]>("/api/templates");
  const sp = useSearchParams();
  const toast = useToast();
  const [sel, setSel] = useState<string | null>(sp.get("id"));
  const [draft, setDraft] = useState<Template | null>(null);
  const [channel, setChannel] = useState<"all" | Template["channel"]>("all");
  const [view, setView] = useState<"desktop" | "mobile">("desktop");
  const [saving, setSaving] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [testTo, setTestTo] = useState("founder@northwind.io");
  const [sending, setSending] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (data && !sel) setSel(data[0].id);
  }, [data, sel]);
  useEffect(() => {
    const t = data?.find((x) => x.id === sel);
    if (t) setDraft(structuredClone(t));
  }, [sel, data]);

  const list = useMemo(() => data?.filter((t) => channel === "all" || t.channel === channel) ?? [], [data, channel]);
  const original = data?.find((x) => x.id === sel);
  const dirty = !!draft && !!original && JSON.stringify(draft) !== JSON.stringify(original);

  function insertVar(v: string) {
    if (!draft) return;
    const el = bodyRef.current;
    const token = `{{${v}}}`;
    if (!el) return setDraft({ ...draft, body: draft.body + token });
    const { selectionStart: a, selectionEnd: b } = el;
    const body = draft.body.slice(0, a) + token + draft.body.slice(b);
    setDraft({ ...draft, body });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + token.length, a + token.length);
    });
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    const r = await api<Template>(`/api/templates/${draft.id}`, { method: "PUT", json: draft });
    setData((d) => d?.map((x) => (x.id === r.id ? r : x)));
    setSaving(false);
    toast({ kind: "success", title: "Template saved" });
  }

  async function createNew() {
    const r = await api<Template>("/api/templates", {
      json: { name: "Untitled template", channel: "email", locale: "en", tone: "friendly", subject: "About your {{plan_name}} payment", body: "Hi {{customer.first_name}},\n\n", updatedAt: "", stats: { sent: 0, openRate: 0, clickRate: 0, recoveryRate: 0 } },
    });
    setData((d) => [...(d ?? []), r]);
    setSel(r.id);
  }

  async function sendTest() {
    setSending(true);
    try {
      await api("/api/templates/x/test", { json: { to: testTo, templateId: draft?.id } });
      toast({ kind: "success", title: "Test sent", body: `Delivered to ${testTo} with sample data` });
      setTestOpen(false);
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        title="Message templates"
        subtitle="Branded, localised copy for every channel. Variables are filled per customer at send time."
        actions={
          <Button icon={<Plus className="size-4" />} onClick={createNew}>
            New template
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        {/* List */}
        <Card className="h-fit overflow-hidden">
          <div className="border-b border-line p-3">
            <Segmented
              value={channel}
              onChange={setChannel}
              options={[
                { value: "all", label: "All" },
                { value: "email", label: "Email" },
                { value: "sms", label: "SMS" },
                { value: "whatsapp", label: "WhatsApp" },
              ]}
            />
          </div>
          <ul className="thin-scroll max-h-[70vh] overflow-y-auto p-1.5">
            {!data && Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="m-1 h-12" />)}
            {list.map((t) => (
              <li key={t.id}>
                <button
                  onClick={() => setSel(t.id)}
                  className={cn("flex w-full cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition", sel === t.id ? "bg-night text-white" : "hover:bg-paper-2")}
                >
                  <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg [&_svg]:size-3.5", sel === t.id ? "bg-white/10 text-revive" : "bg-paper-2 text-muted")}>{CH_ICON[t.channel]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{t.name}</span>
                    <span className={cn("block text-[11px]", sel === t.id ? "text-white/50" : "text-faint")}>
                      {t.locale.toUpperCase()} · {t.stats.sent.toLocaleString()} sent · {pct(t.stats.recoveryRate, 0)} recover
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>

        {/* Editor */}
        {!draft ? (
          <Skeleton className="h-[640px]" />
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="flex flex-col">
              <div className="flex items-center gap-2 border-b border-line px-5 py-3">
                <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="min-w-0 flex-1 bg-transparent text-[15px] font-semibold outline-none" />
                {dirty && <Badge tone="amber">Unsaved</Badge>}
              </div>
              <div className="flex-1 space-y-4 p-5">
                <div className="grid grid-cols-3 gap-3">
                  <Field label="Channel">
                    <Select value={draft.channel} onChange={(e) => setDraft({ ...draft, channel: e.target.value as Template["channel"] })}>
                      <option value="email">Email</option>
                      <option value="sms">SMS</option>
                      <option value="whatsapp">WhatsApp</option>
                    </Select>
                  </Field>
                  <Field label="Language">
                    <Select value={draft.locale} onChange={(e) => setDraft({ ...draft, locale: e.target.value })}>
                      {Object.entries(LOCALES).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Tone">
                    <Select value={draft.tone} onChange={(e) => setDraft({ ...draft, tone: e.target.value as Template["tone"] })}>
                      <option value="friendly">Friendly</option>
                      <option value="neutral">Neutral</option>
                      <option value="urgent">Urgent</option>
                    </Select>
                  </Field>
                </div>
                {draft.channel === "email" && (
                  <>
                    <Field label="Subject">
                      <Input value={draft.subject ?? ""} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
                    </Field>
                    <Field label="Preheader" hint="shown in inbox preview">
                      <Input value={draft.preheader ?? ""} onChange={(e) => setDraft({ ...draft, preheader: e.target.value })} />
                    </Field>
                  </>
                )}
                <Field label="Body" hint={draft.channel === "sms" ? `${fill(draft.body).length}/160 chars · ${Math.ceil(fill(draft.body).length / 160)} segment(s)` : "Markdown links → buttons"}>
                  <Textarea ref={bodyRef} rows={draft.channel === "email" ? 13 : 6} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} className="font-mono text-[12px]" />
                </Field>
                <div>
                  <div className="mb-1.5 text-xs font-medium text-ink-2">Insert variable</div>
                  <div className="flex flex-wrap gap-1">
                    {VARS.map((v) => (
                      <button key={v} onClick={() => insertVar(v)} className="cursor-pointer rounded-md border border-line bg-paper px-1.5 py-0.5 font-mono text-[10px] text-ink-2 hover:border-forest hover:bg-mint">
                        {`{{${v}}}`}
                      </button>
                    ))}
                  </div>
                </div>
                {draft.channel !== "email" && (
                  <p className="rounded-lg bg-amber-soft px-3 py-2 text-[11px] text-[#8a5a0c]">
                    {draft.channel === "sms" ? "SMS is only sent to customers with recorded consent. “Reply STOP” is required in US/CA/AU." : "WhatsApp templates must be pre-approved by Meta before use. Status: approved ✓"}
                  </p>
                )}
              </div>
              <div className="flex items-center justify-between border-t border-line bg-paper/50 px-5 py-3">
                <span className="text-[11px] text-faint">Updated {ago(draft.updatedAt)}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" icon={<Send className="size-3.5" />} onClick={() => setTestOpen(true)}>
                    Send test
                  </Button>
                  <Button size="sm" icon={<Save className="size-3.5" />} disabled={!dirty} loading={saving} onClick={save}>
                    Save
                  </Button>
                </div>
              </div>
            </Card>

            {/* Preview */}
            <Card className="flex flex-col overflow-hidden">
              <div className="flex items-center justify-between border-b border-line px-5 py-3">
                <span className="text-[13px] font-semibold">Preview</span>
                <div className="flex items-center gap-2">
                  <Badge tone="neutral">
                    <Globe className="size-3" /> {LOCALES[draft.locale]}
                  </Badge>
                  {draft.channel === "email" && (
                    <Segmented
                      value={view}
                      onChange={setView}
                      options={[
                        { value: "desktop", label: <Monitor className="size-3.5" /> },
                        { value: "mobile", label: <Smartphone className="size-3.5" /> },
                      ]}
                    />
                  )}
                </div>
              </div>
              <div className="dots flex flex-1 justify-center bg-paper p-6">
                {draft.channel === "email" ? <EmailPreview t={draft} narrow={view === "mobile"} /> : <PhonePreview t={draft} />}
              </div>
              <div className="grid grid-cols-4 border-t border-line text-center">
                {[
                  ["Sent", draft.stats.sent.toLocaleString()],
                  ["Opened", pct(draft.stats.openRate, 0)],
                  ["Clicked", pct(draft.stats.clickRate, 0)],
                  ["Recovered", pct(draft.stats.recoveryRate, 0)],
                ].map(([l, v]) => (
                  <div key={l} className="border-r border-line py-3 last:border-0">
                    <div className="text-[15px] font-semibold num">{v}</div>
                    <div className="text-[10px] tracking-wide text-faint uppercase">{l}</div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </div>

      <Modal
        open={testOpen}
        onClose={() => setTestOpen(false)}
        title="Send a test"
        subtitle="Uses sample customer data. Delivered through your connected provider in test mode."
        footer={
          <>
            <Button variant="ghost" onClick={() => setTestOpen(false)}>
              Cancel
            </Button>
            <Button loading={sending} onClick={sendTest} icon={<Send className="size-3.5" />}>
              Send test
            </Button>
          </>
        }
      >
        <Field label={draft?.channel === "email" ? "Email address" : "Phone number"}>
          <Input value={testTo} onChange={(e) => setTestTo(e.target.value)} />
        </Field>
      </Modal>
    </div>
  );
}

function renderBody(body: string) {
  return fill(body)
    .split("\n\n")
    .map((para, i) => {
      const m = para.match(/^\[(.+)\]\((.+)\)$/);
      if (m)
        return (
          <p key={i} className="my-5">
            <span className="inline-block rounded-lg bg-forest px-5 py-2.5 text-[13px] font-semibold text-white">{m[1]}</span>
          </p>
        );
      return (
        <p key={i} className="my-3 whitespace-pre-line">
          {para}
        </p>
      );
    });
}

function EmailPreview({ t, narrow }: { t: Template; narrow: boolean }) {
  return (
    <div className={cn("light-island w-full text-ink transition-all", narrow ? "max-w-[340px]" : "max-w-[520px]")}>
      <div className="mb-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-card">
        <div className="flex items-center gap-2 text-[11px] text-muted">
          <span className="grid size-6 place-items-center rounded-full bg-forest text-[10px] font-bold text-revive">N</span>
          <span>
            <b className="text-ink">Northwind</b> &lt;billing@northwind.io&gt;
          </span>
        </div>
        <div className="mt-1.5 text-[13px] font-semibold">{fill(t.subject ?? "")}</div>
        <div className="truncate text-[11px] text-faint">{fill(t.preheader ?? "")}</div>
      </div>
      <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
        <div className="flex items-center gap-2 border-b border-line px-6 py-4">
          <span className="grid size-7 place-items-center rounded-lg bg-forest text-xs font-bold text-revive">N</span>
          <span className="text-sm font-semibold">Northwind</span>
        </div>
        <div className="px-6 py-2 text-[13px] leading-relaxed text-ink-2">{renderBody(t.body)}</div>
        <div className="border-t border-line bg-paper/60 px-6 py-3 text-[10px] text-faint">
          Northwind Labs · 12 Harbour St, Sydney NSW · You&apos;re receiving this because you have an active subscription.
        </div>
      </div>
    </div>
  );
}

function PhonePreview({ t }: { t: Template }) {
  const wa = t.channel === "whatsapp";
  return (
    <div className="light-island w-[270px] rounded-[38px] border-[10px] border-night bg-night text-ink shadow-pop">
      <div className={cn("h-[460px] overflow-hidden rounded-[28px]", wa ? "bg-[#efeae2]" : "bg-surface")}>
        <div className={cn("flex items-center gap-2 px-4 pt-7 pb-3 text-xs", wa ? "bg-[#075e54] text-white" : "border-b border-line")}>
          <span className={cn("grid size-7 place-items-center rounded-full text-[10px] font-bold", wa ? "bg-white/20" : "bg-forest text-revive")}>N</span>
          <span className="font-semibold">Northwind</span>
        </div>
        <div className="p-3">
          <div className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-[12px] leading-snug whitespace-pre-line", wa ? "rounded-tl-sm bg-white shadow-sm" : "rounded-bl-sm bg-paper-2")}>
            {fill(t.body)}
            <div className="mt-1 text-right text-[9px] text-faint">10:02</div>
          </div>
        </div>
      </div>
    </div>
  );
}
