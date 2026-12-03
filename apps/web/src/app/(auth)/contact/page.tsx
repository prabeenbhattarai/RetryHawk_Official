"use client";

import { CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ErrorNote } from "@/components/app/email-notice";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/client";

export default function Page() {
  return (
    <Suspense>
      <ContactPage />
    </Suspense>
  );
}

// For sole traders / personal businesses without a company email domain.
// The team reviews each request manually before creating an account.
function ContactPage() {
  const sp = useSearchParams();
  const [f, setF] = useState({ name: "", email: sp.get("email") ?? "", business: "", website: "", revenue: "lt5k", provider: "stripe", message: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ref, setRef] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ reference: string }>("/api/contact", { json: f });
      setRef(r.reference);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (ref)
    return (
      <div className="animate-fade-up">
        <CheckCircle2 className="size-12 text-forest" />
        <h1 className="font-display mt-5 text-[44px] leading-none tracking-tight">Request received</h1>
        <p className="mt-3 text-sm text-muted">
          Thanks {f.name.split(" ")[0]}. Our team will review your business and reply to <b className="text-ink">{f.email}</b> within one business day.
        </p>
        <div className="mt-6 rounded-xl border border-line bg-surface p-4 text-xs text-muted">
          Reference <code className="font-mono font-semibold text-ink">{ref}</code>
        </div>
        <Link href="/" className="mt-6 inline-block text-sm font-medium text-ink hover:underline">
          ← Back to RetryHawk
        </Link>
      </div>
    );

  return (
    <>
      <h1 className="font-display text-[44px] leading-none tracking-tight">Talk to us</h1>
      <p className="mt-2 text-sm text-muted">
        Running a personal or sole-trader business without a company email? Tell us about it and we&apos;ll verify you manually.
      </p>
      <div className="mt-5 grid grid-cols-2 gap-2 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-2.5 py-2 shadow-card">
          <Clock className="size-3.5 text-forest" /> Reply within 1 business day
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-surface px-2.5 py-2 shadow-card">
          <ShieldCheck className="size-3.5 text-forest" /> Manual business check
        </span>
      </div>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Your name">
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Email" hint="any email is fine">
            <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
        </div>
        <Field label="What does your business do?">
          <Input value={f.business} onChange={(e) => setF({ ...f, business: e.target.value })} placeholder="e.g. Online yoga memberships" />
        </Field>
        <Field label="Website or store link" hint="optional">
          <Input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} placeholder="instagram.com/… or yourstore.com" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monthly recurring revenue">
            <Select value={f.revenue} onChange={(e) => setF({ ...f, revenue: e.target.value })}>
              <option value="lt5k">Under $5k</option>
              <option value="5-10k">$5k to $10k</option>
              <option value="10-50k">$10k to $50k</option>
              <option value="gt50k">Over $50k</option>
            </Select>
          </Field>
          <Field label="Billing provider">
            <Select value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })}>
              {["stripe", "paddle", "chargebee", "lemonsqueezy", "paypal", "shopify", "other"].map((p) => (
                <option key={p} value={p}>
                  {p === "lemonsqueezy" ? "Lemon Squeezy" : p[0].toUpperCase() + p.slice(1)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Anything else?" hint="optional">
          <Textarea rows={3} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} placeholder="ABN / registration number, how many subscribers, etc." />
        </Field>
        {error && <ErrorNote message={error} />}
        <Button size="lg" className="w-full" loading={busy}>
          Send request
        </Button>
      </form>
      <p className="mt-6 text-sm text-muted">
        Have a company email?{" "}
        <Link href="/signup" className="font-medium text-ink hover:underline">
          Sign up instantly
        </Link>
      </p>
    </>
  );
}
