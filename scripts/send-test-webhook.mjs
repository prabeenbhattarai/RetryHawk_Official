#!/usr/bin/env node
// Sends signed sample Stripe events to the local webhook endpoint, using the
// STRIPE_WEBHOOK_SECRET from apps/web/.env.local. No Stripe account needed.
//
//   node scripts/send-test-webhook.mjs failed insufficient_funds 4900
//   node scripts/send-test-webhook.mjs failed expired_card 39900 --invoice in_test_123
//   node scripts/send-test-webhook.mjs paid --invoice in_test_123
//   node scripts/send-test-webhook.mjs replay      (sends the previous event again)

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(new URL("../apps/web/package.json", import.meta.url));
const Stripe = require("stripe");

const env = Object.fromEntries(
  readFileSync(new URL("../apps/web/.env.local", import.meta.url), "utf8")
    .split("\n")
    .map((l) => l.match(/^([A-Z_]+)="?([^"#]*)"?/))
    .filter(Boolean)
    .map((m) => [m[1], m[2].trim()]),
);
const secret = env.STRIPE_WEBHOOK_SECRET;
if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET missing in apps/web/.env.local");

const url = process.env.WEBHOOK_URL ?? "http://localhost:3000/api/webhooks/stripe";
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const kind = args[0] ?? "failed";
const last = new URL("../.data/last-webhook.json", import.meta.url);
const rand = () => Math.random().toString(36).slice(2, 10);
const now = Math.floor(Date.now() / 1000);

let event;
if (kind === "replay") {
  if (!existsSync(last)) throw new Error("Nothing to replay yet");
  event = JSON.parse(readFileSync(last, "utf8"));
} else {
  const invoice = flag("--invoice") ?? `in_test_${rand()}`;
  const customer = flag("--customer") ?? "cus_test_olivia";
  const amount = Number(args[2] ?? 4900);
  const obj = {
    id: invoice,
    object: "invoice",
    customer,
    customer_email: flag("--email") ?? "olivia@example.com",
    customer_name: "Olivia Kim",
    customer_address: { country: flag("--country") ?? "US" },
    amount_due: amount,
    amount_paid: kind === "paid" ? amount : 0,
    currency: flag("--currency") ?? "usd",
    attempt_count: Number(flag("--attempt") ?? 1),
    status: kind === "paid" ? "paid" : "open",
    parent: { type: "subscription_details", subscription_details: { subscription: flag("--subscription") ?? "sub_test_olivia" } },
    lines: { data: [{ description: "Team plan (monthly)" }] },
    last_finalization_error: kind === "failed" ? { code: "card_declined", decline_code: args[1] ?? "insufficient_funds", network_advice_code: flag("--advice") ?? null } : null,
  };
  event = { id: `evt_test_${rand()}`, object: "event", type: kind === "paid" ? "invoice.paid" : "invoice.payment_failed", created: now, livemode: false, data: { object: obj } };
}

const payload = JSON.stringify(event);
const header = Stripe.webhooks.generateTestHeaderString({ payload, secret });
const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": header }, body: payload });
writeFileSync(last, payload);
console.log(res.status, JSON.stringify(await res.json()));
