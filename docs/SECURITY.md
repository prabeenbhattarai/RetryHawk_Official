# Security

What protects RetryHawk, and what to keep in place when deploying.

## Built in

| Area | Protection |
|---|---|
| Access | `proxy.ts` rejects every API call without a session (401), except sign-in/sign-up, contact, the Stripe webhook, the cron and customer card-update links. Dashboard pages redirect to sign-in. The dashboard layout re-checks the session in the database. |
| Tenants | Every read and write is scoped to the signed-in user's company (`merchantId`). Ids from the URL are always looked up together with the company. |
| Roles | Owners and admins change things; viewers can only look (`requireWriter`). Only the owner manages the team and disconnects Stripe. Invites must use the company's email domain. |
| Forged requests | Session cookie is `HttpOnly`, `Secure` in production, `SameSite=Lax`. State-changing API calls must come from our own origin (403 otherwise). |
| Passwords and codes | scrypt hashes; 10+ characters with letters and a number. 6-digit codes are hashed, expire in 15 minutes and lock after 5 wrong tries. Accounts lock for 15 minutes after 5 wrong passwords. |
| Rate limits | Postgres-backed, shared by all instances: sign-in (30/15 min per IP, 10/15 min per email), sign-up, code checks, code resends (one per 30 s, five per hour), contact form (5/hour per IP), Google sign-in starts. |
| Sessions | Random 32-byte tokens; only their SHA-256 is stored. 30 days, refreshed with use, deleted on sign-out. |
| Google | Workspace accounts only (`hd` claim), PKCE, state and nonce checked, email must be verified and on the Workspace domain. |
| Stripe | Webhooks verified by signature on the raw body; refused if no secret is set. Connect uses a state cookie. Live keys are refused unless `RETRYHAWK_ALLOW_LIVE=true`. Simulation is off with live keys. |
| Redirects | `?next=` only accepts same-site paths (`lib/safe-next.ts`). |
| Errors | Database, network and code errors are logged and replaced by a generic message; internals never reach the browser. |
| Headers | Content-Security-Policy (own origin only, no framing), HSTS, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy. API responses are `no-store`. |
| Exports | CSV cells that would run as spreadsheet formulas are prefixed so they stay text. |
| Customer links | HMAC-signed with `RETRYHAWK_LINK_SECRET` (required in production); no card data ever reaches RetryHawk. |
| Cron | `CRON_SECRET` compared in constant time; required in production. |
| Dependencies | `npm audit --omit=dev` is clean; `effect` is pinned to a patched version through `overrides`. |

## Keep in place when deploying

- Set `RETRYHAWK_LINK_SECRET`, `CRON_SECRET` (long random strings) and the Stripe and Google secrets only in Vercel's environment variables, never in git.
- Set `RESEND_API_KEY` and `EMAIL_FROM` before relying on email sign-up: without them, production can't send verification codes (Google sign-in still works).
- Turn on two-factor authentication for the GitHub, Vercel, Stripe, Google Cloud and Neon accounts. Anyone in those accounts can read every secret.
- Keep `RETRYHAWK_DRY_RUN=true` for the first live connection until you've checked the decisions.
- Protect the `main` branch on GitHub (no force-push, CI must pass): every push deploys.
- Rotate a secret straight away if it's ever pasted into a chat, an issue or a commit.
