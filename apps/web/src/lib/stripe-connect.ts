"use client";

// Opens Stripe Connect in a centered popup. The customer logs in to Stripe,
// picks the account to connect, approves, and the popup closes itself.
// The result arrives over BroadcastChannel / localStorage / postMessage
// (see server/stripe-popup.ts). If the browser blocks popups, falls back to
// a normal redirect, which lands back on /dashboard.

export type StripeConnectResult = { ok: true; account: string; imported: number } | { ok: false; error: string };

const START = "/api/stripe/connect/start";

export function openStripeConnect(handlers: { onResult: (r: StripeConnectResult) => void; onClosed?: () => void }) {
  const w = 520;
  const h = 760;
  const left = Math.max(0, window.screenX + (window.outerWidth - w) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - h) / 2);
  const popup = window.open(`${START}?popup=1`, "retryhawk-stripe", `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
  if (!popup) {
    window.location.href = START;
    return () => {};
  }
  popup.focus();

  let done = false;
  const channel = "BroadcastChannel" in window ? new BroadcastChannel("retryhawk-stripe") : null;
  const finish = (data: unknown) => {
    const r = data as (StripeConnectResult & { source?: string }) | null;
    if (done || !r || r.source !== "retryhawk-stripe") return;
    done = true;
    cleanup();
    handlers.onResult(r);
  };
  const onBroadcast = (e: MessageEvent) => finish(e.data);
  const onMessage = (e: MessageEvent) => e.origin === window.location.origin && finish(e.data);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== "retryhawk-stripe" || !e.newValue) return;
    try {
      finish(JSON.parse(e.newValue));
    } catch {}
  };
  channel?.addEventListener("message", onBroadcast);
  window.addEventListener("message", onMessage);
  window.addEventListener("storage", onStorage);

  // Stripe's pages may cut our link to the popup, which then reads as "closed"
  // while it's still open. So closing only stops the spinner; we keep listening.
  const poll = window.setInterval(() => {
    if (popup.closed) {
      window.clearInterval(poll);
      if (!done) handlers.onClosed?.();
    }
  }, 600);
  const giveUp = window.setTimeout(cleanup, 15 * 60_000);

  function cleanup() {
    window.clearInterval(poll);
    window.clearTimeout(giveUp);
    channel?.removeEventListener("message", onBroadcast);
    channel?.close();
    window.removeEventListener("message", onMessage);
    window.removeEventListener("storage", onStorage);
  }
  return cleanup;
}
