-- AlterTable
ALTER TABLE "FailedPayment" ADD COLUMN     "lockedBy" TEXT,
ADD COLUMN     "lockedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "jobId" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'message';

-- CreateIndex
CREATE INDEX "FailedPayment_status_lockedUntil_idx" ON "FailedPayment"("status", "lockedUntil");
