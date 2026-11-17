-- CreateEnum
CREATE TYPE "DeliveryOutcome" AS ENUM ('DELIVERED', 'FAILED', 'POSTPONED', 'CANCEL_REQUESTED');

-- AlterEnum
ALTER TYPE "ScanResult" ADD VALUE 'WRONG_BATCH';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "assignedBatchId" TEXT,
ADD COLUMN     "attemptCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "cancelRequestReason" TEXT,
ADD COLUMN     "cancelRequestedAt" TIMESTAMP(3),
ADD COLUMN     "cancelRequestedById" TEXT,
ADD COLUMN     "codCollected" DECIMAL(18,2),
ADD COLUMN     "codDiscrepancy" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "postponedUntil" TIMESTAMP(3),
ADD COLUMN     "returnedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "delivery_attempts" (
    "id" TEXT NOT NULL,
    "clientActionId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "batchId" TEXT,
    "outcome" "DeliveryOutcome" NOT NULL,
    "reason" TEXT,
    "note" TEXT,
    "currency" "Currency" NOT NULL,
    "codExpected" DECIMAL(18,2) NOT NULL,
    "codCollected" DECIMAL(18,2),
    "postponedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "delivery_attempts_clientActionId_key" ON "delivery_attempts"("clientActionId");

-- CreateIndex
CREATE INDEX "delivery_attempts_orderId_createdAt_idx" ON "delivery_attempts"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "delivery_attempts_driverId_createdAt_idx" ON "delivery_attempts"("driverId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "orders_assignedBatchId_idx" ON "orders"("assignedBatchId");

-- CreateIndex
CREATE INDEX "orders_cancelRequestedAt_idx" ON "orders"("cancelRequestedAt");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_assignedBatchId_fkey" FOREIGN KEY ("assignedBatchId") REFERENCES "batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_cancelRequestedById_fkey" FOREIGN KEY ("cancelRequestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ── Phase 4 guards (hand-written) ───────────────────────────────────────────

-- Delivery attempts are an append-only record of what drivers reported.
CREATE TRIGGER delivery_attempts_append_only BEFORE UPDATE OR DELETE ON delivery_attempts
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- One open dispatch run and one open return check-in per driver; one open
-- merchant-return handover per merchant.
CREATE UNIQUE INDEX batches_one_open_dispatch_per_driver ON batches ("assigneeId")
  WHERE type = 'DISPATCH' AND status = 'OPEN';
CREATE UNIQUE INDEX batches_one_open_return_receipt_per_driver ON batches ("assigneeId")
  WHERE type = 'RETURN_RECEIPT' AND status = 'OPEN';
CREATE UNIQUE INDEX batches_one_open_merchant_return_per_merchant ON batches ("merchantId")
  WHERE type = 'MERCHANT_RETURN' AND status = 'OPEN';

ALTER TABLE batches ADD CONSTRAINT batches_driver_batches_have_assignee
  CHECK (type NOT IN ('DISPATCH', 'RETURN_RECEIPT') OR "assigneeId" IS NOT NULL);
ALTER TABLE batches ADD CONSTRAINT batches_merchant_return_has_merchant
  CHECK (type <> 'MERCHANT_RETURN' OR "merchantId" IS NOT NULL);

ALTER TABLE orders ADD CONSTRAINT orders_cod_collected_non_negative CHECK ("codCollected" IS NULL OR "codCollected" >= 0);
ALTER TABLE orders ADD CONSTRAINT orders_attempt_count_non_negative CHECK ("attemptCount" >= 0);
ALTER TABLE delivery_attempts ADD CONSTRAINT delivery_attempts_cod_non_negative
  CHECK ("codExpected" >= 0 AND ("codCollected" IS NULL OR "codCollected" >= 0));
-- A delivered outcome always records the cash collected.
ALTER TABLE delivery_attempts ADD CONSTRAINT delivery_attempts_delivered_has_cod
  CHECK (outcome <> 'DELIVERED' OR "codCollected" IS NOT NULL);
