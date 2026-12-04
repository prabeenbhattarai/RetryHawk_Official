import "server-only";

// Ending a Stripe Connect attempt. In a popup, the result page tells the
// dashboard tab what happened and closes itself. Stripe's pages can cut the
// popup off from its opener, so the message also goes over a same-origin
// BroadcastChannel and localStorage, which don't depend on that link.
// Without a popup, it's a plain redirect back to the dashboard.

export type ConnectResult = { ok: true; account: string; imported: number } | { ok: false; error: string };

export const STATE_COOKIE = "rh_stripe_state";

export function finishConnect(req: Request, popup: boolean, r: ConnectResult) {
  if (!popup) {
    const q = r.ok ? `stripe=connected&imported=${r.imported}` : `stripe_error=${encodeURIComponent(r.error)}`;
    return Response.redirect(new URL(`/dashboard?${q}`, req.url), 303);
  }
  const payload = JSON.stringify({ source: "retryhawk-stripe", ...r }).replace(/</g, "\\u003c");
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const title = r.ok ? "Stripe connected" : "Stripe wasn't connected";
  const body = r.ok ? `We found ${r.imported} failed invoice${r.imported === 1 ? "" : "s"} to recover. You can close this window.` : esc(r.error);
  return new Response(
    `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="font-family:system-ui,sans-serif;background:#f5f4ef;color:#13150f;display:grid;place-items:center;min-height:100vh;margin:0">
<main style="background:#fff;border:1px solid #e4e2d9;border-radius:20px;padding:32px;max-width:380px;margin:16px;text-align:center">
<h1 style="font-size:22px;margin:0 0 8px">${title}</h1><p style="color:#6b6f64;line-height:1.6;margin:0 0 20px">${body}</p>
<button onclick="window.close()" style="background:#13150f;color:#f5f4ef;border:0;border-radius:999px;padding:10px 22px;font-size:14px;cursor:pointer">Close window</button>
</main>
<script>
(function () {
  var r = ${payload};
  try { new BroadcastChannel("retryhawk-stripe").postMessage(r); } catch (e) {}
  try { localStorage.setItem("retryhawk-stripe", JSON.stringify(Object.assign({ at: Date.now() }, r))); } catch (e) {}
  try { if (window.opener) window.opener.postMessage(r, location.origin); } catch (e) {}
  setTimeout(function () { window.close(); }, 150);
})();
</script></body>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}
