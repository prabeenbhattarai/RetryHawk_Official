"use client";

import { MailCheck } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { ErrorNote } from "@/components/app/email-notice";
import { Button } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/client";

export default function Page() {
  return (
    <Suspense>
      <VerifyEmail />
    </Suspense>
  );
}

function VerifyEmail() {
  const email = useSearchParams().get("email") ?? "";
  const router = useRouter();
  const toast = useToast();
  const [digits, setDigits] = useState(["", "", "", "", "", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(30);
  const [resending, setResending] = useState(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    setDevCode(sessionStorage.getItem("rh_dev_code"));
    refs.current[0]?.focus();
  }, []);
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function submit(code = digits.join("")) {
    if (code.length !== 6) return setError("Enter all 6 digits");
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/verify", { json: { email, code } });
      sessionStorage.removeItem("rh_dev_code");
      toast({ kind: "success", title: "Email verified", body: "Let's connect your billing provider." });
      router.push("/dashboard");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  function setAt(i: number, v: string) {
    const clean = v.replace(/\D/g, "");
    if (clean.length > 1) {
      const next = clean.slice(0, 6).split("");
      const d = [...digits].map((_, j) => next[j] ?? "");
      setDigits(d);
      refs.current[Math.min(5, next.length)]?.focus();
      if (next.length === 6) submit(next.join(""));
      return;
    }
    const d = [...digits];
    d[i] = clean;
    setDigits(d);
    if (clean && i < 5) refs.current[i + 1]?.focus();
    if (clean && i === 5 && d.every(Boolean)) submit(d.join(""));
  }

  return (
    <>
      <span className="grid size-12 place-items-center rounded-2xl bg-mint text-forest">
        <MailCheck className="size-6" />
      </span>
      <h1 className="font-display mt-5 text-[44px] leading-none tracking-tight">Check your inbox</h1>
      <p className="mt-2 text-sm text-muted">
        We sent a 6-digit code to <b className="text-ink">{email || "your work email"}</b>. Verifying confirms you can receive email on your business domain.
      </p>
      <form
        className="mt-8"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex gap-2">
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => {
                refs.current[i] = el;
              }}
              value={d}
              inputMode="numeric"
              maxLength={6}
              onChange={(e) => setAt(i, e.target.value)}
              onKeyDown={(e) => e.key === "Backspace" && !d && i > 0 && refs.current[i - 1]?.focus()}
              className="num h-14 w-full rounded-xl border border-line bg-surface text-center font-mono text-2xl shadow-card outline-none focus:border-ink/40 focus:ring-4 focus:ring-revive/40"
            />
          ))}
        </div>
        {error && <div className="mt-4"><ErrorNote message={error} /></div>}
        <Button size="lg" className="mt-5 w-full" loading={busy}>
          Verify email
        </Button>
      </form>
      <div className="mt-5 flex items-center justify-between text-xs text-muted">
        <button
          disabled={cooldown > 0 || resending}
          className="cursor-pointer font-medium text-ink hover:underline disabled:cursor-default disabled:text-faint disabled:no-underline"
          onClick={async () => {
            setResending(true);
            try {
              const r = await api<{ devCode: string }>("/api/auth/resend", { json: { email } });
              sessionStorage.setItem("rh_dev_code", r.devCode);
              setDevCode(r.devCode);
              setCooldown(30);
              toast({ kind: "success", title: "New code sent" });
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setResending(false);
            }
          }}
        >
          {resending ? "Sending…" : cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
        </button>
        <a href="/signup" className="hover:text-ink">Wrong email?</a>
      </div>
      {devCode && (
        <div className="mt-6 rounded-xl border border-dashed border-line-2 bg-surface p-3 text-xs text-muted">
          <b className="text-ink">Local dev:</b> no email is actually sent. Your code is <code className="font-mono font-semibold text-ink">{devCode}</code>
        </div>
      )}
    </>
  );
}
