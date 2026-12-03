"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, Input } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { ErrorNote, PersonalEmailNotice } from "@/components/app/email-notice";
import { ApiError, api } from "@/lib/client";

export default function LoginPage() {
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"creds" | "2fa">("creds");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; reason?: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (step === "2fa") {
        if (!/^\d{6}$/.test(code)) throw new ApiError("Enter the 6-digit code from your authenticator app");
        router.push("/dashboard");
        return;
      }
      const r = await api<{ requires2fa: boolean }>("/api/auth/login", { json: { email, password } });
      if (r.requires2fa) setStep("2fa");
      else router.push("/dashboard");
    } catch (err) {
      setError({ message: (err as Error).message, reason: err instanceof ApiError ? err.reason : undefined });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="font-display text-[44px] leading-none tracking-tight">{step === "2fa" ? "Two-factor check" : "Welcome back"}</h1>
      <p className="mt-2 text-sm text-muted">{step === "2fa" ? "Enter the code from your authenticator app." : "Sign in to see what RetryHawk recovered while you were away."}</p>

      {step === "creds" && (
        <>
          <Button
            variant="secondary"
            size="lg"
            className="mt-8 w-full"
            onClick={async () => {
              await api("/api/auth/login", { json: { email: "founder@northwind.io", password: "google-oauth" } });
              router.push("/dashboard");
            }}
            icon={<GoogleIcon />}
          >
            Continue with Google Workspace
          </Button>
          <p className="mt-2 text-center text-[11px] text-faint">Company Google Workspace accounts only. Personal Gmail isn&apos;t accepted.</p>
          <div className="my-6 flex items-center gap-3 text-[11px] text-faint">
            <span className="h-px flex-1 bg-line" /> or with email <span className="h-px flex-1 bg-line" />
          </div>
        </>
      )}

      <form onSubmit={submit} className={step === "2fa" ? "mt-8 space-y-4" : "space-y-4"}>
        {step === "creds" ? (
          <>
            <Field label="Work email">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoFocus />
            </Field>
            <Field label="Password" hint={<button type="button" className="cursor-pointer hover:text-ink" onClick={() => toast({ kind: "info", title: "Reset link sent (demo)" })}>Forgot?</button>}>
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </Field>
          </>
        ) : (
          <Field label="6-digit code">
            <Input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="123456" className="h-12 text-center font-mono text-xl tracking-[0.5em]" autoFocus />
          </Field>
        )}
        {error?.reason === "personal" ? (
          <PersonalEmailNotice message={error.message} email={email} />
        ) : error?.reason === "unverified" ? (
          <p className="rounded-lg bg-amber-soft px-3 py-2 text-xs text-[#8a5a0c]">
            {error.message}{" "}
            <Link href={`/verify-email?email=${encodeURIComponent(email)}`} className="font-semibold underline">
              Enter your code
            </Link>
          </p>
        ) : (
          error && <ErrorNote message={error.message} />
        )}
        <Button size="lg" className="w-full" loading={busy}>
          {step === "2fa" ? "Verify & sign in" : "Sign in"}
        </Button>
      </form>

      {step === "creds" && (
        <div className="mt-6 rounded-xl border border-dashed border-line-2 bg-surface p-3 text-xs text-muted">
          <b className="text-ink">Local demo:</b> any <i>business</i> email + 8-char password works (gmail, outlook etc. are rejected). Use an email starting with <code className="font-mono">2fa</code> to see the 2FA step.{" "}
          <button
            type="button"
            className="cursor-pointer font-medium text-forest hover:underline"
            onClick={() => {
              setEmail("founder@northwind.io");
              setPassword("retryhawk-demo");
            }}
          >
            Fill demo account
          </button>
        </div>
      )}
      <p className="mt-6 text-sm text-muted">
        New to RetryHawk?{" "}
        <Link href="/signup" className="font-medium text-ink hover:underline">
          Create a business account
        </Link>
        <span className="mx-2 text-faint">·</span>
        <Link href="/contact" className="font-medium text-ink hover:underline">
          Contact us
        </Link>
      </p>
    </>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4">
      <path fill="#4285F4" d="M22.5 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h5.9a5 5 0 0 1-2.2 3.3v2.7h3.5c2.1-1.9 3.3-4.7 3.3-8z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.5-2.7c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2.1v2.8A11 11 0 0 0 12 23z" />
      <path fill="#FBBC05" d="M5.7 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.1a11 11 0 0 0 0 9.8l3.6-2.8z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.3 1.7l3.2-3.2A11 11 0 0 0 2.1 7.1l3.6 2.8C6.6 7.4 9.1 5.4 12 5.4z" />
    </svg>
  );
}
