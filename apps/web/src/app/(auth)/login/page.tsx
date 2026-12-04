"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ErrorNote, PersonalEmailNotice } from "@/components/app/email-notice";
import { Button, Field, Input } from "@/components/ui";
import { ApiError, api, useApi } from "@/lib/client";

export default function Page() {
  return (
    <Suspense>
      <LoginPage />
    </Suspense>
  );
}

function LoginPage() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = sp.get("next");
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  const { data: status } = useApi<{ googleEnabled: boolean }>("/api/auth/session");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; reason?: string } | null>(sp.get("error") ? { message: sp.get("error")!, reason: sp.get("reason") ?? undefined } : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api("/api/auth/login", { json: { email, password } });
      router.push(safeNext);
      router.refresh();
    } catch (err) {
      setError({ message: (err as Error).message, reason: err instanceof ApiError ? err.reason : undefined });
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="font-display text-[44px] leading-none tracking-tight">Welcome back</h1>
      <p className="mt-2 text-sm text-muted">Sign in to see what RetryHawk recovered while you were away.</p>

      <a href={`/api/auth/google/start${next ? `?next=${encodeURIComponent(safeNext)}` : ""}`} aria-disabled={status && !status.googleEnabled}>
        <Button variant="secondary" size="lg" className="mt-8 w-full" icon={<GoogleIcon />} disabled={!!status && !status.googleEnabled} type="button">
          Continue with Google Workspace
        </Button>
      </a>
      <p className="mt-2 text-center text-[11px] text-faint">
        {status && !status.googleEnabled ? "Google sign-in isn't set up on this server yet." : "Company Google Workspace accounts only. Personal Gmail isn't accepted."}
      </p>
      <div className="my-6 flex items-center gap-3 text-[11px] text-faint">
        <span className="h-px flex-1 bg-line" /> or with email <span className="h-px flex-1 bg-line" />
      </div>

      <form onSubmit={submit} className="space-y-4">
        <Field label="Work email">
          <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoFocus />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" />
        </Field>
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
          Sign in
        </Button>
      </form>

      <p className="mt-6 text-sm text-muted">
        New to RetryHawk?{" "}
        <Link href="/signup" className="font-medium text-ink hover:underline">
          Create a business account
        </Link>
        <span className="mx-2 text-faint">·</span>
        <Link href="/dashboard" className="font-medium text-ink hover:underline">
          Explore the demo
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
