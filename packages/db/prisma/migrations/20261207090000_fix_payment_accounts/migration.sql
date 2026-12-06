-- Correct the billing account on payments recorded before accounts were tracked.
-- The previous migration gave them the company's connected account at deploy time,
-- which is wrong for a company that had switched Stripe accounts. Each payment came
-- in through a Stripe invoice event (a real webhook or the 90-day import), and that
-- event records the true account, so take it from there.
UPDATE "FailedPayment" f
SET "accountId" = src.account
FROM (
  SELECT DISTINCT ON (w."merchantId", w.payload->'data'->'object'->>'id')
    w."merchantId" AS merchant,
    w.payload->'data'->'object'->>'id' AS invoice,
    COALESCE(w.payload->>'account', 'self') AS account
  FROM "WebhookEvent" w
  WHERE w."merchantId" IS NOT NULL AND w.type LIKE 'invoice.%'
  ORDER BY w."merchantId", w.payload->'data'->'object'->>'id', w."receivedAt" ASC
) src
WHERE src.merchant = f."merchantId"
  AND src.invoice = f."externalInvoiceId"
  AND f."accountId" IS DISTINCT FROM src.account;

-- Daily metric rows from before accounts were tracked can't be attributed reliably;
-- drop them so no account shows another's history (the cron records fresh rows daily).
DELETE FROM "MetricDaily" WHERE "day" < CURRENT_DATE;

-- Cached Stripe numbers are keyed by account already; nothing to fix there.
