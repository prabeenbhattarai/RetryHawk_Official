# Running RetryHawk with a real Stripe test account

Everything here uses Stripe **test mode**. No real cards are charged. The app refuses `sk_live_` keys unless `RETRYHAWK_ALLOW_LIVE=true` is set on purpose.

## 1. One-time setup

```bash
npm install                 # installs every workspace and generates the Prisma client
npm run db:start            # local Postgres on port 5433, data in .data/ (git-ignored)
cp packages/db/.env.example packages/db/.env
npm run db:migrate          # creates the tables
npm run db:seed             # dev merchant, Stripe connection "self", 3 sequences
cp apps/web/.env.example apps/web/.env.local
```

Prefer Docker? `docker compose up -d` gives you the same database on the same port.

## 2. Add your Stripe test key

1. Open https://dashboard.stripe.com/test/apikeys
2. Copy the **Secret key** (starts with `sk_test_`)
3. Paste it into `apps/web/.env.local` as `STRIPE_SECRET_KEY="sk_test_..."`

Keep this file private. It's ignored by git.

## 3. Forward Stripe webhooks to your machine

```bash
stripe login                # once, opens your browser
npm run stripe:listen       # leave this running
```

`stripe listen` prints a signing secret (`whsec_...`). Put it in `apps/web/.env.local` as `STRIPE_WEBHOOK_SECRET`, then restart the dev server:

```bash
npm run dev
```

## 4. Make a payment fail

In a second terminal, the quickest way:

```bash
stripe trigger invoice.payment_failed
```

For specific decline reasons, create a customer and subscription in the Stripe dashboard using Stripe's test cards, for example:

| Card | Result |
|---|---|
| `4000 0000 0000 0341` | Attaches, then fails on charge (generic decline) |
| `4000 0000 0000 9995` | Insufficient funds |
| `4000 0000 0000 0069` | Expired card |
| `4000 0027 6000 3184` | Needs 3D Secure authentication |

Each failure appears in the `stripe listen` terminal and is stored by RetryHawk. Look at it with:

```bash
npm run db:studio           # browse the tables in your browser
```

## 5. Without a Stripe account

`npm run webhook:test` sends correctly signed sample events to your local endpoint:

```bash
npm run webhook:test -- failed insufficient_funds 4900 --invoice in_test_1
npm run webhook:test -- replay                       # same event again, should be a duplicate
npm run webhook:test -- failed expired_card 39900 --country GB --currency gbp
npm run webhook:test -- paid --invoice in_test_1
```

## What is live so far

| Piece | Status |
|---|---|
| Webhook endpoint `POST /api/webhooks/stripe` | Signature check, stored once per event id, failed events reprocessed on redelivery |
| `invoice.payment_failed` | Customer and failed payment saved, decline code read from the PaymentIntent, sequence chosen, steps planned, first decision recorded |
| Repeat failures | Same invoice updated, Stripe's own retries detected and flagged |
| `invoice.paid` | Marked recovered, remaining steps and reviews closed, recovery attributed |
| Subscription cancelled | Recovery stopped |
| Disputes | Customer flagged, the engine holds everything for review |
| Worker that runs the steps | **Next** (BullMQ or a cron route) |
| Dashboard reading the database | **Next** (still shows demo data) |
| Stripe Connect OAuth for other merchants | Later |

## Deploying (Vercel + Neon)

1. Create a Postgres database on https://neon.tech (free tier is fine) and copy its connection string.
2. In Vercel, import the GitHub repo and set **Root Directory** to `apps/web`.
3. Add environment variables: `DATABASE_URL`, `STRIPE_SECRET_KEY` (test), `STRIPE_WEBHOOK_SECRET`.
4. Run migrations against Neon once: `DATABASE_URL="<neon url>" npm run db:migrate` and `npm run db:seed`.
5. In Stripe (test mode) → Developers → Webhooks, add `https://<your-app>.vercel.app/api/webhooks/stripe` and use that endpoint's signing secret for `STRIPE_WEBHOOK_SECRET`.
