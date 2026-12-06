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

## 6. Run the recovery worker

The worker runs every scheduled step (reminders, retries, the end of a sequence) through the decision engine.

```bash
npm run worker                                              # checks every 30 seconds
npm run worker -- --once                                    # one pass and exit
npm run worker -- --once --as-of 2027-01-15T00:00:00Z        # fast-forward: run everything due by then
```

**Dry run** is on until `STRIPE_SECRET_KEY` is set. In dry run the whole flow works (decisions, reviews, timelines, messages to the log) but nothing is charged and nothing changes in Stripe. With a `sk_test_` key, retries call Stripe test mode for real.

Emails print to the worker log until you add a `RESEND_API_KEY`.

## 7. See it in the dashboard

Open http://localhost:3000/dashboard and switch the top-bar toggle from **Demo** to **Live**. Overview, Failed payments, the payment timeline and actions, the Review queue, the webhook log and "Simulate failure" then use your database. The badge next to the toggle says **Dry run** or **Stripe test mode**.

Sequences, templates, settings (including review rules) and the audit log are also live. Edits there change what the worker does for new steps: templates are the actual reminder text, review rules decide what waits for you, and retry settings (quiet hours, payday timing, messaging-only mode) feed the decision engine. Reports, integrations and pre-dunning still show demo data.

## Tests

```bash
npm run db:test:prepare     # once: migrations on the retryhawk_test database
npm test                    # engine, planner and runner tests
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
| Worker | `npm run worker` or `/api/cron/run-due`; Postgres leases so one worker handles an invoice at a time |
| Retries | `invoices.pay` with idempotency keys, decline codes recorded, dry run until a key is set |
| Reminders | Email via Resend (or the log), SMS and WhatsApp to the log until Twilio is added |
| Card-update links | Signed `/u/<token>` links that record the click and open the Stripe Billing Portal or the invoice page for 3D Secure |
| Owner reviews | Held steps, approve or choose an alternative, safe fallback on timeout |
| Dashboard on real data | Overview, payments, payment detail, review queue, webhook log (Live toggle) |
| Sequences, templates, settings, audit log on real data | Live, validated on save, every change audited |
| Accounts | Work-email sign-up with a 6-digit code, scrypt passwords, lockout after 5 failures, 30-day sessions stored as hashes |
| Google Workspace | Register or sign in with a company Google account (personal Gmail refused); colleagues on the same domain join as viewers |
| Stripe Connect | Merchants connect their own Stripe, the last 90 days of failed invoices are imported, disconnect from the app or from Stripe |
| Twilio SMS and WhatsApp | **Next** |

## Signing in

The Live toggle needs a signed-in user, and live data is always scoped to that user's company.

- **Seeded owner:** set `SEED_OWNER_PASSWORD` in `packages/db/.env` (10+ characters, letters and a number), run `npm run db:seed`, then sign in as `founder@northwind.io`. Re-seeding never resets an existing password.
- **New account:** `/signup` with an email on your company domain. Without `RESEND_API_KEY` the code is printed to the server log and shown on the page in development.

## Google Workspace sign-in

1. [console.cloud.google.com](https://console.cloud.google.com) > create a project > **APIs & Services > OAuth consent screen**: user type External, app name RetryHawk, scopes `openid`, `email`, `profile`.
2. **Credentials > Create credentials > OAuth client ID**, type Web application.
3. Authorised redirect URI: `http://localhost:3000/api/auth/google/callback` (add your Vercel URL the same way later).
4. Put the client id and secret in `apps/web/.env.local` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, restart `npm run dev`.

Only accounts that Google reports as part of a Workspace (`hd` claim) are accepted. The first person from a domain becomes the owner; later colleagues join that company as viewers.

## Connecting a merchant's Stripe (Stripe Connect)

This is how other businesses connect their Stripe to RetryHawk. Your own test key from step 2 is still used for the platform itself.

1. Stripe dashboard (test mode) > **Settings > Connect**, finish the platform profile.
2. **Connect > Onboarding options > OAuth**: turn on OAuth for Standard accounts, copy the `ca_...` client id into `STRIPE_CONNECT_CLIENT_ID`, and add the redirect URI `http://localhost:3000/api/stripe/connect/callback`.
3. Webhooks for connected accounts. Locally:

   ```bash
   stripe listen --forward-connect-to localhost:3000/api/webhooks/stripe
   ```

   Put the printed secret in `STRIPE_CONNECT_WEBHOOK_SECRET`. In production, add an endpoint with "Listen to events on Connected accounts" for `invoice.payment_failed`, `invoice.paid`, `invoice.payment_succeeded`, `invoice.voided`, `invoice.marked_uncollectible`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `account.application.deauthorized`.

   The subscription, refund and invoice-status events keep the "Your Stripe business" numbers current: when one arrives, open dashboards show **New activity in Stripe · Reload data**.
4. Sign in, open `/onboarding`, pick Stripe, **Connect Stripe**. After you approve, RetryHawk imports open invoices that failed in the last 90 days and plans their recovery.

Disconnecting (onboarding page, or removing the app in Stripe) stops all work on that account.

## Plans, credits and success fees (RetryHawk's own billing)

RetryHawk bills businesses on **your RetryHawk Stripe account** (the same `STRIPE_SECRET_KEY`). Plans, credit costs and fees live in `packages/core/src/billing.ts`; the docs, landing page and billing pages all read from there.

- **Free:** sign up, connect Stripe, see the plan, Live activity, practice mode, analytics.
- **Plans** (Starter $29, Growth $79, Scale $199) include monthly credits and a 14-day trial with 300 credits on the first plan. Credit packs: 500 for $15.
- **Credits** are spent only on real work (retry 1, email 1, SMS/WhatsApp 4, plan-changing decision 2, owner review 3, payday learning 2). At 0 the engine pauses.
- **Success fee** (4% / 2.5% / 1.5%) only on payments RetryHawk recovered, after the first $100. Added to the next RetryHawk invoice as a pending invoice item.
- **Guarantee:** if a month's recovered total is below the plan price, the price is credited to the next invoice.

Setup in Stripe (test mode first):

1. Nothing to create by hand: the three plan products and prices are created automatically (with lookup keys) the first time someone subscribes.
2. **Settings → Billing → Customer portal**: turn it on (lets owners update cards, see invoices and cancel).
3. **Developers → Webhooks → Add destination → Your account** (not connected accounts), URL `https://www.retryhawk.com/api/webhooks/stripe`, events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`. Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
4. Locally: `stripe listen --forward-to localhost:3000/api/webhooks/stripe` and use the printed secret.

Billing events carry `metadata.retryhawk_merchant`, so they are handled as billing and never mixed with a connected merchant's own events.

## Deploying (Vercel + Neon)

**Database: Neon Postgres.** Neon is serverless Postgres and the database Vercel itself offers in its Marketplace (Vercel's own "Postgres" product moved to Neon). It has a free tier, scales to zero when idle, and gives you a pooled connection string that suits serverless functions. RetryHawk needs nothing beyond plain Postgres, so you can switch later without code changes.

1. In Vercel, open **Storage → Create → Neon** (or sign up at neon.tech). Pick the region closest to your customers and your Vercel functions, for example **AWS Sydney (ap-southeast-2)** with Vercel region **syd1**. Keeping both in one region matters more for speed than the plan you choose.
2. Neon gives two connection strings. Use the **pooled** one as `DATABASE_URL` (the app) and the **direct** one as `DIRECT_URL` (migrations).
3. In Vercel, import the GitHub repo and set **Root Directory** to `apps/web`. Under Settings → Functions, set the region to match the database.
4. Add environment variables: `DATABASE_URL`, `DIRECT_URL`, `STRIPE_SECRET_KEY` (test), `STRIPE_WEBHOOK_SECRET`, `RETRYHAWK_LINK_SECRET`, `CRON_SECRET`, `RETRYHAWK_APP_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and optionally `RESEND_API_KEY`, `STRIPE_CONNECT_CLIENT_ID`, `STRIPE_CONNECT_WEBHOOK_SECRET`.
5. Tables are created automatically. Vercel runs `vercel-build` (in `apps/web/package.json`), which calls `scripts/migrate-on-deploy.mjs` before `next build`:
   - **Production deploys** apply any pending migrations. It uses `DIRECT_URL`, or `DATABASE_URL_UNPOOLED` from Vercel's Neon integration, and falls back to `DATABASE_URL`. If no database URL is set, the build fails with a message, so a site that can't sign anyone in never goes live.
   - **Preview deploys** skip migrations, because previews usually share the production database. Set `RETRYHAWK_MIGRATE_PREVIEWS=true` if your previews have their own database.
   - Migrations only apply committed files and never reset data. If one fails, the deploy stops and the previous version keeps running.

   No seeding is needed in production: the first person to register a company becomes its owner. To migrate by hand instead: `DIRECT_URL="<neon direct url>" npm run db:deploy`.
6. In Stripe (test mode) → Developers → Webhooks, add `https://<your-app>.vercel.app/api/webhooks/stripe` and use that endpoint's signing secret for `STRIPE_WEBHOOK_SECRET`.
7. Steps are run by Vercel Cron calling `/api/cron/run-due` (see `apps/web/vercel.json`, every 5 minutes). The Hobby plan only allows daily crons, so on Hobby either upgrade or run `npm run worker` on a small always-on host (Railway, Render or Fly.io) pointed at the same database.

**Alternatives if you'd rather not use Neon:** Supabase (Postgres plus auth and storage, free tier), Prisma Postgres (made by the Prisma team, serverless), or Railway (cheap Postgres and a good home for the worker). All work with the same `DATABASE_URL`.
