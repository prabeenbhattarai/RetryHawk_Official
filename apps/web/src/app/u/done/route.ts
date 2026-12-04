// Where Stripe sends customers back after updating their card or confirming a payment.
export const dynamic = "force-static";

export function GET() {
  return new Response(
    `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>You're all set</title>
<body style="font-family:system-ui,sans-serif;background:#f5f4ef;color:#13150f;display:grid;place-items:center;min-height:100vh;margin:0">
<main style="background:#fff;border:1px solid #e4e2d9;border-radius:20px;padding:32px;max-width:420px;margin:16px">
<h1 style="font-size:22px;margin:0 0 8px">You're all set</h1><p style="color:#6b6f64;line-height:1.6;margin:0">Thanks for updating your payment details. You can close this page.</p></main></body>`,
    { headers: { "content-type": "text/html; charset=utf-8" } },
  );
}
