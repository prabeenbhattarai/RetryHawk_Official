-- Tie payments, webhook events and daily metrics to the billing account they came
-- from, so a company that connects different Stripe accounts never sees them mixed.

-- Failed payments: existing rows take the company's current (or most recent) Stripe account.
ALTER TABLE "FailedPayment" ADD COLUMN "accountId" TEXT;
UPDATE "FailedPayment" f SET "accountId" = COALESCE((
  SELECT c."externalAccountId" FROM "Connection" c
  WHERE c."merchantId" = f."merchantId" AND c.provider = f.provider
  ORDER BY (c.status = 'active') DESC, c."connectedAt" DESC LIMIT 1
), 'unknown');
ALTER TABLE "FailedPayment" ALTER COLUMN "accountId" SET NOT NULL;
CREATE INDEX "FailedPayment_merchantId_accountId_status_idx" ON "FailedPayment"("merchantId", "accountId", "status");

-- Webhook events: the account is in the stored payload ("account" for Connect events).
ALTER TABLE "WebhookEvent" ADD COLUMN "accountId" TEXT;
UPDATE "WebhookEvent" SET "accountId" = COALESCE(payload->>'account', 'self');
CREATE INDEX "WebhookEvent_merchantId_accountId_receivedAt_idx" ON "WebhookEvent"("merchantId", "accountId", "receivedAt");

-- Daily metrics: one row per company, account and day.
ALTER TABLE "MetricDaily" ADD COLUMN "accountId" TEXT;
UPDATE "MetricDaily" m SET "accountId" = COALESCE((
  SELECT c."externalAccountId" FROM "Connection" c
  WHERE c."merchantId" = m."merchantId" AND c.provider = 'stripe'
  ORDER BY (c.status = 'active') DESC, c."connectedAt" DESC LIMIT 1
), 'unknown');
ALTER TABLE "MetricDaily" ALTER COLUMN "accountId" SET NOT NULL;
DROP INDEX "MetricDaily_merchantId_day_key";
CREATE UNIQUE INDEX "MetricDaily_merchantId_accountId_day_key" ON "MetricDaily"("merchantId", "accountId", "day");
