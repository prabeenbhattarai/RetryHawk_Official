# RetryHawk: failed payment recovery (frontend prototype)

Next.js 16 + Tailwind v4 dashboard for recovering failed subscription payments.
Everything runs on localhost against an **in-memory mock API** (Next route handlers),
so every flow is clickable before the real backend exists.

```bash
npm --prefix apps/web install
npm run dev          # http://localhost:3000
```

## Flows to try

| URL | What it shows |
|---|---|
| `/` | Marketing site with live revenue-loss calculator |
| `/signup` → `/verify-email` → `/onboarding` | Business sign-up (work email must match company website; gmail/outlook/etc. rejected) → 6-digit email code (shown on screen in local dev) → connect provider → import → strategy → DNS → go live |
| `/login` | Business emails only; unverified sign-ups are sent back to verify. Emails starting `2fa` show the 2FA step |
| `/contact` | For sole traders / personal businesses without a company domain. Sends a request for manual review. |
| `/dashboard` | Overview: recovered $, recovery rate, at-risk, attribution, live activity, up-next queue |
| `/dashboard/simulator` | **Fire a fake Stripe webhook** and step through ingest → classify → plan → retry/message → recover |
| `/dashboard/payments` | Filterable list, bulk actions, per-payment timeline with retry / remind / pause / stop |
| `/update/<paymentId>` | Customer-facing card-update page (simulated provider portal) |
| `/dashboard/sequences` | Visual sequence editor with best-practice checks |
| `/dashboard/templates` | Email / SMS / WhatsApp editor with live preview + test send |
| `/dashboard/pre-dunning` | Expiring cards with 30/14/7-day reminders |
| `/dashboard/reports` | Monthly trend, time-to-recover, breakdowns + CSV export |
| `/dashboard/integrations` | Billing, messaging, alerts, CRM, analytics connectors |
| `/dashboard/developers` | Webhook event log with payload viewer + replay (idempotency), API keys, outgoing webhooks |
| `/dashboard/audit`, `/settings`, `/billing` | Audit trail, branding/domain/retry/team settings, plans |

Press **⌘K** anywhere in the dashboard for the command palette.

## Decision engine

Every step a sequence wants to run goes through `decide()` in `apps/web/src/lib/core/decision/` before anything happens. It is pure TypeScript with no framework code, so the real worker can reuse it as is.

Order of checks:

1. **Anything to collect?** Invoice paid or void, or subscription cancelled: stop.
2. **Safe to touch the customer?** Open dispute: hold everything and ask the owner.
3. **Hard rules** (never sent for review, only make things safer): card network retry limits (Visa 15, Mastercard 10 per 30 days), network advice codes (Mastercard MAC 01/02/03/21, Visa R0/R1/R3), expired cards, hard and fraud declines, 3DS, India e-mandate limits, the merchant's own retry and message caps, consent per channel, do-not-contact.
4. **Best action** for the decline type: retry, card update link or authentication link.
5. **Best time**: payday patterns per country, the customer's quiet hours, issuer waiting periods.
6. **Risk score and approval**: high value invoices, cancelling valuable or long-standing customers, provider retries also enabled, changed amounts, customers who asked to cancel, unknown decline codes (low confidence) or any score at or above the configured risk level go to the **Review queue**.

Under the hood `decide()` is a council of specialist agents (Ledger, Guardian, Analyst, Messenger, Timekeeper, Risk officer and a Chair) that write findings, proposals and vetoes to a shared board in a fixed order of authority. The full discussion is stored with every decision and shown in the dashboard. The agents are rule-based, so decisions are deterministic, instant, free and covered by tests.

Reviews never run until the owner approves or picks an alternative. If nobody answers before the timeout, the safest alternative is applied. A timeout never charges or cancels. Review rules are editable in Settings → Review rules.

```bash
npm test                       # 91 core tests + 16 runner tests
```

## Layout

```
apps/web/src
  app/            pages (marketing, auth, onboarding, dashboard/*, update/[token]) + app/api/* mock routes
  components/     ui primitives, app shell, charts, timeline
  lib/core/       decline classifier + recovery engine (provider-agnostic; reusable in the real backend)
  lib/mock/       deterministic seed data + in-memory store (POST /api/dev/reset to reseed)
  lib/types.ts    domain types = future API contract
```

Swapping to the real backend: keep `lib/types.ts`, point `lib/client.ts` at the API,
and move `lib/core/*` into `packages/core`.
