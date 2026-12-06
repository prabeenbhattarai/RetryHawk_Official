-- Hourly work limit per company, and when each step ran.
ALTER TABLE "Merchant" ADD COLUMN "stepsPerHour" INTEGER NOT NULL DEFAULT 5;
ALTER TABLE "ScheduledJob" ADD COLUMN "doneAt" TIMESTAMP(3);
CREATE INDEX "ScheduledJob_doneAt_idx" ON "ScheduledJob"("doneAt");
