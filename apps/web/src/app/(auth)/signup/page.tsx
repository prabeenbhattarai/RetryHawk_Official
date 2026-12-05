"use client";

import { Check, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ErrorNote, PersonalEmailNotice } from "@/components/app/email-notice";
import { Button, Field, Input, cn } from "@/components/ui";
import { ApiError, api } from "@/lib/client";
import { useSession } from "@/lib/use-session";
import { checkBusinessEmail, domainsMatch } from "@retryhawk/core";

export default function SignupPage() {
  const router = useRouter();
  const session = useSession();
  // Already signed in: go to the dashboard instead of creating another account.
  useEffect(() => {
    if (session?.signedIn) router.replace("/dashboard");
  }, [session?.signedIn, router]);
  const [f, setF] = useState({ name: "", company: "", website: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; reason?: string } | null>(null);
  const rules = [
    { ok: f.password.length >= 10, t: "10+ characters" },
    { ok: /[a-z]/i.test(f.password), t: "A letter" },
    { ok: /\d/.test(f.password), t: "A number" },
  ];

  // Live checks so people know before they submit.
  const emailCheck = useMemo(() => (f.email.includes("@") && f.email.includes(".") ? checkBusinessEmail(f.email) : null), [f.email]);
  const match = emailCheck?.ok && f.website ? domainsMatch(emailCheck.domain, f.website) : null;
  const personal = (emailCheck && !emailCheck.ok && emailCheck.reason === "personal") || error?.reason === "personal";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ email: string; devCode: string }>("/api/auth/signup", { json: f });
      sessionStorage.setItem("rh_dev_code", r.devCode);
      router.push(`/verify-email?email=${encodeURIComponent(r.email)}`);
    } catch (err) {
      setError({ message: (err as Error).message, reason: err instanceof ApiError ? err.reason : undefined });
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="font-display text-[44px] leading-none tracking-tight">Start recovering</h1>
      <p className="mt-2 text-sm text-muted">For registered businesses. Sign up with your company email and we&apos;ll verify it before you get access.</p>
      <a href={`/api/auth/google/start?company=${encodeURIComponent(f.company)}&website=${encodeURIComponent(f.website)}`}>
        <Button type="button" variant="secondary" size="lg" className="mt-8 w-full">
          Register with Google Workspace
        </Button>
      </a>
      <p className="mt-2 text-center text-[11px] text-faint">Fastest: Google has already verified your company domain, so no email code is needed.</p>
      <div className="my-6 flex items-center gap-3 text-[11px] text-faint">
        <span className="h-px flex-1 bg-line" /> or with email <span className="h-px flex-1 bg-line" />
      </div>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Your name">
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Alex Rivera" autoFocus />
          </Field>
          <Field label="Business name">
            <Input value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} placeholder="Northwind Labs Pty Ltd" />
          </Field>
        </div>
        <Field label="Company website">
          <Input value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} placeholder="northwind.io" />
        </Field>
        <Field
          label="Work email"
          hint={
            emailCheck?.ok ? (
              match === false ? (
                <span className="inline-flex items-center gap-1 text-ember"><X className="size-3" /> doesn&apos;t match website</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-forest"><Check className="size-3" /> business domain</span>
              )
            ) : undefined
          }
        >
          <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="you@yourcompany.com" className={cn(personal && "border-amber")} />
        </Field>
        {personal ? (
          <PersonalEmailNotice message={emailCheck && !emailCheck.ok ? emailCheck.message : error?.message ?? ""} email={f.email} />
        ) : null}
        <Field label="Password">
          <Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} placeholder="Create a password" />
        </Field>
        <div className="flex gap-3">
          {rules.map((r) => (
            <span key={r.t} className={cn("inline-flex items-center gap-1 text-[11px] transition", r.ok ? "text-forest" : "text-faint")}>
              <Check className="size-3" /> {r.t}
            </span>
          ))}
        </div>
        {error && error.reason !== "personal" && <ErrorNote message={error.message} />}
        <Button size="lg" className="w-full" loading={busy} disabled={!!personal}>
          Create account &amp; verify email
        </Button>
        <p className="text-[11px] text-faint">By continuing you agree to the Terms and the Data Processing Agreement.</p>
      </form>
      <p className="mt-6 text-sm text-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-ink hover:underline">
          Sign in
        </Link>
        <span className="mx-2 text-faint">·</span>
        <Link href="/contact" className="font-medium text-ink hover:underline">
          Sole trader? Contact us
        </Link>
      </p>
    </>
  );
}
