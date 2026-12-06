-- Per-company practice mode. Every company, existing ones included, starts in dry run
-- and the owner switches to live recovery from the dashboard.
ALTER TABLE "Merchant" ADD COLUMN "dryRun" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Merchant" ADD COLUMN "liveSince" TIMESTAMP(3);
