"use client";

import { AlertTriangle, ArrowLeft, GripVertical, Info, Save, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { STEP_COLOR, STEP_ICON } from "@/components/app/timeline";
import { Badge, Button, Card, CardHeader, CategoryBadge, Field, Input, Select, Skeleton, Switch, Textarea, cn } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api, useApi } from "@/lib/client";
import { CATEGORY_META } from "@/lib/core/declines";
import type { DeclineCategory, Sequence, SequenceStep, StepType, Template } from "@/lib/types";

const TYPES: { type: StepType; label: string }[] = [
  { type: "retry", label: "Retry" },
  { type: "email", label: "Email" },
  { type: "sms", label: "SMS" },
  { type: "whatsapp", label: "WhatsApp" },
  { type: "final", label: "Final notice" },
];
const CATS: DeclineCategory[] = ["SOFT", "HARD", "AUTH_REQUIRED", "FRAUD", "UNKNOWN"];
const sid = () => "st_" + Math.random().toString(36).slice(2, 8);

export default function SequenceEditor() {
  const { id } = useParams<{ id: string }>();
  const { data } = useApi<Sequence>(`/api/sequences/${id}`);
  const { data: templates } = useApi<Template[]>("/api/templates");
  const toast = useToast();
  const [s, setS] = useState<Sequence | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setS(structuredClone(data));
  }, [data]);

  const update = (patch: Partial<Sequence>) => {
    setS((x) => (x ? { ...x, ...patch } : x));
    setDirty(true);
  };
  const updateStep = (sid: string, patch: Partial<SequenceStep>) => update({ steps: s!.steps.map((x) => (x.id === sid ? { ...x, ...patch } : x)) });

  const sorted = useMemo(() => (s ? [...s.steps].sort((a, b) => a.day - b.day) : []), [s]);
  const warnings = useMemo(() => {
    if (!s) return [];
    const w: string[] = [];
    if (!s.steps.some((x) => x.day === 0 && x.type !== "retry")) w.push("No message on day 0. Customers recover fastest when they hear about it right away.");
    if (s.steps.some((x) => x.type === "retry" && x.day === 0)) w.push("A retry on day 0 usually fails for the same reason. Start retries from day 1.");
    const retries = s.steps.filter((x) => x.type === "retry").length;
    if (retries > 5) w.push(`${retries} retries is a lot. Card networks can flag excessive attempts (Visa allows about 15 in 30 days).`);
    if (s.appliesTo.some((c) => c === "HARD" || c === "FRAUD") && retries > 0) w.push("Retry steps will be skipped for Hard/Fraud declines in this sequence.");
    if (!s.steps.some((x) => x.type === "final")) w.push("No final notice. Tell customers before their access is paused.");
    return w;
  }, [s]);

  async function save() {
    if (!s) return;
    setSaving(true);
    try {
      const r = await api<Sequence>(`/api/sequences/${s.id}`, { method: "PUT", json: { ...s, steps: sorted } });
      setS(r);
      setDirty(false);
      toast({ kind: "success", title: "Sequence saved", body: "New failures will follow this plan. In-flight payments keep their schedule." });
    } catch (e) {
      toast({ kind: "error", title: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  function addStep(type: StepType) {
    const last = sorted[sorted.length - 1]?.day ?? 0;
    const tpl = type === "email" ? "tpl_second" : type === "sms" ? "tpl_sms" : type === "whatsapp" ? "tpl_whatsapp" : type === "final" ? "tpl_final" : undefined;
    update({ steps: [...s!.steps, { id: sid(), day: last + 2, type, label: type === "retry" ? "Smart retry" : type === "final" ? "Final notice" : `${TYPES.find((t) => t.type === type)!.label} reminder`, templateId: tpl, smart: type === "retry" }] });
  }

  if (!s)
    return (
      <div className="mx-auto max-w-[1280px] space-y-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-[600px]" />
      </div>
    );

  const maxDay = Math.max(21, ...s.steps.map((x) => x.day));

  return (
    <div className="mx-auto max-w-[1280px]">
      <Link href="/dashboard/sequences" className="mb-4 inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" /> Sequences
      </Link>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <input
          value={s.name}
          onChange={(e) => update({ name: e.target.value })}
          className="font-display min-w-0 flex-1 bg-transparent text-[34px] leading-tight tracking-tight outline-none focus:underline decoration-line-2 underline-offset-8"
        />
        {dirty && <Badge tone="amber">Unsaved changes</Badge>}
        <Button icon={<Save className="size-4" />} loading={saving} disabled={!dirty} onClick={save}>
          Save sequence
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {/* Timeline ruler */}
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between text-xs">
              <span className="font-semibold">Schedule at a glance</span>
              <span className="text-muted">Times shown in each customer&apos;s local timezone</span>
            </div>
            <div className="relative h-20">
              <div className="absolute top-9 right-0 left-0 h-1 rounded-full bg-paper-2" />
              {Array.from({ length: Math.floor(maxDay / 7) + 1 }).map((_, i) => (
                <span key={i} className="absolute top-14 -translate-x-1/2 text-[10px] text-faint" style={{ left: `${((i * 7) / maxDay) * 100}%` }}>
                  Day {i * 7}
                </span>
              ))}
              {sorted.map((st) => {
                const stack = sorted.filter((x) => x.day === st.day).indexOf(st);
                return (
                  <span
                    key={st.id}
                    title={`Day ${st.day} · ${st.label}`}
                    className={cn("absolute grid size-7 -translate-x-1/2 place-items-center rounded-lg shadow-card ring-2 ring-surface [&_svg]:size-3.5", STEP_COLOR[st.type])}
                    style={{ left: `${(st.day / maxDay) * 100}%`, top: 24 - stack * 22 }}
                  >
                    {STEP_ICON[st.type]}
                  </span>
                );
              })}
            </div>
          </Card>

          {/* Steps */}
          <Card>
            <CardHeader title="Steps" subtitle="Ordered by day. Smart retries snap to paydays for insufficient-funds and run at 9am local." />
            <ol className="relative px-5 pb-2">
              {sorted.map((st, i) => (
                <li key={st.id} className="relative flex gap-4 pb-4">
                  {i < sorted.length - 1 && <span className="absolute top-10 bottom-0 left-[27px] w-px bg-line" />}
                  <div className="flex w-14 shrink-0 flex-col items-center pt-1">
                    <span className={cn("grid size-9 place-items-center rounded-xl [&_svg]:size-4", STEP_COLOR[st.type])}>{STEP_ICON[st.type]}</span>
                  </div>
                  <div className="flex-1 rounded-xl border border-line bg-paper/40 p-3.5 transition hover:border-line-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <GripVertical className="size-4 text-faint" />
                      <div className="flex items-center gap-1 rounded-lg border border-line bg-surface pl-2 text-xs">
                        Day
                        <input
                          type="number"
                          min={0}
                          max={60}
                          value={st.day}
                          onChange={(e) => updateStep(st.id, { day: Math.max(0, Number(e.target.value)) })}
                          className="num h-7 w-12 rounded-r-lg bg-transparent px-1 text-center font-semibold outline-none"
                        />
                      </div>
                      <Select value={st.type} onChange={(e) => updateStep(st.id, { type: e.target.value as StepType })} className="h-8 w-36 text-xs">
                        {TYPES.map((t) => (
                          <option key={t.type} value={t.type}>
                            {t.label}
                          </option>
                        ))}
                      </Select>
                      <Input value={st.label} onChange={(e) => updateStep(st.id, { label: e.target.value })} className="h-8 min-w-40 flex-1 text-xs" />
                      <button onClick={() => update({ steps: s.steps.filter((x) => x.id !== st.id) })} className="cursor-pointer rounded-md p-1.5 text-faint hover:bg-ember-soft hover:text-ember">
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-4 pl-6 text-xs">
                      {st.type === "retry" ? (
                        <>
                          <label className="flex items-center gap-2">
                            <Switch checked={!!st.smart} onChange={(v) => updateStep(st.id, { smart: v })} />
                            <span>
                              Smart timing <span className="text-faint">(payday + timezone aware)</span>
                            </span>
                          </label>
                          <span className="inline-flex items-center gap-1 text-faint">
                            <Info className="size-3" /> Skipped for Hard / Fraud / SCA
                          </span>
                        </>
                      ) : (
                        <label className="flex items-center gap-2">
                          <span className="text-muted">Template</span>
                          <Select value={st.templateId ?? ""} onChange={(e) => updateStep(st.id, { templateId: e.target.value })} className="h-7 w-64 text-xs">
                            {templates
                              ?.filter((t) => (st.type === "final" ? t.channel === "email" : t.channel === st.type))
                              .map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name} ({t.locale})
                                </option>
                              ))}
                          </Select>
                          {st.templateId && (
                            <Link href={`/dashboard/templates?id=${st.templateId}`} className="text-muted hover:text-ink">
                              Edit →
                            </Link>
                          )}
                        </label>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
              <span className="mr-1 text-xs text-muted">Add step:</span>
              {TYPES.map((t) => (
                <Button key={t.type} size="xs" variant="secondary" onClick={() => addStep(t.type)} icon={<span className="[&_svg]:size-3">{STEP_ICON[t.type]}</span>}>
                  {t.label}
                </Button>
              ))}
            </div>
          </Card>
        </div>

        {/* Settings */}
        <div className="space-y-4">
          <Card>
            <CardHeader title="Rules" />
            <div className="space-y-4 px-5 pb-5">
              <Field label="Description">
                <Textarea rows={2} value={s.description} onChange={(e) => update({ description: e.target.value })} className="text-xs" />
              </Field>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium">Active</span>
                <Switch checked={s.active} onChange={(v) => update({ active: v })} />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium">Default sequence</span>
                <Switch checked={s.isDefault} onChange={(v) => update({ isDefault: v })} />
              </div>
              <div>
                <div className="mb-1.5 text-xs font-medium">Applies to decline types</div>
                <div className="space-y-1.5">
                  {CATS.map((c) => (
                    <label key={c} className="flex cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        className="accent-forest"
                        checked={s.appliesTo.includes(c)}
                        onChange={(e) => update({ appliesTo: e.target.checked ? [...s.appliesTo, c] : s.appliesTo.filter((x) => x !== c) })}
                      />
                      <CategoryBadge category={c} />
                      <span className="text-muted">{CATEGORY_META[c].label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <Field label="Minimum invoice amount (USD)" hint="optional">
                <Input type="number" value={s.minAmount ? s.minAmount / 100 : ""} onChange={(e) => update({ minAmount: e.target.value ? Number(e.target.value) * 100 : undefined })} placeholder="Any amount" />
              </Field>
              <Field label="When the sequence ends unpaid">
                <Select value={s.endAction} onChange={(e) => update({ endAction: e.target.value as Sequence["endAction"] })}>
                  <option value="cancel">Cancel the subscription</option>
                  <option value="pause">Pause the subscription</option>
                  <option value="unpaid">Mark invoice uncollectible, keep subscription</option>
                </Select>
              </Field>
            </div>
          </Card>

          <Card className={cn(warnings.length ? "border-amber/30" : "border-forest/20")}>
            <CardHeader title={warnings.length ? `${warnings.length} suggestions` : "Looks great"} subtitle="Best-practice checks" />
            <ul className="space-y-2 px-5 pb-5">
              {warnings.map((w) => (
                <li key={w} className="flex gap-2 text-xs text-ink-2">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber" /> {w}
                </li>
              ))}
              {!warnings.length && (
                <li className="flex gap-2 text-xs text-forest">
                  <Sparkles className="size-3.5" /> Balanced cadence with an early message and a final notice.
                </li>
              )}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
