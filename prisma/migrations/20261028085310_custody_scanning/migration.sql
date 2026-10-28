-- AlterEnum
ALTER TYPE "ScanResult" ADD VALUE 'AMBIGUOUS';

-- DropIndex
DROP INDEX "scan_events_orderId_idx";

-- AlterTable
ALTER TABLE "batches" ADD COLUMN     "closeNote" TEXT,
ADD COLUMN     "closedById" TEXT,
ADD COLUMN     "receivedInId" TEXT;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "importId" TEXT;

-- AlterTable
ALTER TABLE "scan_events" ADD COLUMN     "message" TEXT;

-- CreateTable
CREATE TABLE "custody_events" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "fromCustody" "Custody",
    "toCustody" "Custody" NOT NULL,
    "fromHolderId" TEXT,
    "toHolderId" TEXT,
    "actorId" TEXT NOT NULL,
    "batchId" TEXT,
    "scanEventId" TEXT,
    "reason" TEXT NOT NULL,
    "txId" BIGINT NOT NULL DEFAULT txid_current(),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "custody_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_imports" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "merchantId" TEXT,
    "rowCount" INTEGER NOT NULL,
    "createdCount" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_imports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "custody_events_scanEventId_key" ON "custody_events"("scanEventId");

-- CreateIndex
CREATE INDEX "custody_events_orderId_createdAt_idx" ON "custody_events"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "custody_events_toCustody_createdAt_idx" ON "custody_events"("toCustody", "createdAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "order_imports_idempotencyKey_key" ON "order_imports"("idempotencyKey");

-- CreateIndex
CREATE INDEX "scan_events_orderId_createdAt_idx" ON "scan_events"("orderId", "createdAt");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_importId_fkey" FOREIGN KEY ("importId") REFERENCES "order_imports"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_receivedInId_fkey" FOREIGN KEY ("receivedInId") REFERENCES "batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_events" ADD CONSTRAINT "custody_events_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_events" ADD CONSTRAINT "custody_events_fromHolderId_fkey" FOREIGN KEY ("fromHolderId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_events" ADD CONSTRAINT "custody_events_toHolderId_fkey" FOREIGN KEY ("toHolderId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_events" ADD CONSTRAINT "custody_events_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_events" ADD CONSTRAINT "custody_events_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custody_events" ADD CONSTRAINT "custody_events_scanEventId_fkey" FOREIGN KEY ("scanEventId") REFERENCES "scan_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_imports" ADD CONSTRAINT "order_imports_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "merchants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_imports" ADD CONSTRAINT "order_imports_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ═════════════════════ Hand-written guards (see docs/DATABASE.md §4) ═════════════════════

-- custody_events is an audit trail: append-only, like order_events and scan_events.
CREATE TRIGGER custody_events_append_only BEFORE UPDATE OR DELETE ON custody_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- At most one OPEN pickup batch per merchant, so an order can never be expected
-- in two open pickups at the same time.
CREATE UNIQUE INDEX batches_one_open_pickup_per_merchant ON batches ("merchantId")
  WHERE type = 'PICKUP' AND status = 'OPEN';

ALTER TABLE batches ADD CONSTRAINT batches_pickup_has_merchant
  CHECK (type <> 'PICKUP' OR "merchantId" IS NOT NULL);
ALTER TABLE batches ADD CONSTRAINT batches_closed_consistent
  CHECK ((status = 'OPEN') = ("closedAt" IS NULL));
ALTER TABLE batches ADD CONSTRAINT batches_received_in_only_pickups
  CHECK ("receivedInId" IS NULL OR type = 'PICKUP');

-- The custody state machine (mirrors src/domain/state/order-states.ts).
CREATE OR REPLACE FUNCTION custody_transition_allowed(f "Custody", t "Custody") RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT (f::text, t::text) IN (
    ('AT_MERCHANT',       'WITH_PICKUP_AGENT'),
    ('WITH_PICKUP_AGENT', 'AT_WAREHOUSE'),
    ('WITH_PICKUP_AGENT', 'MISSING'),
    ('WITH_PICKUP_AGENT', 'AT_MERCHANT'),
    ('AT_WAREHOUSE',      'WITH_DRIVER'),
    ('AT_WAREHOUSE',      'RETURNED_TO_MERCHANT'),
    ('AT_WAREHOUSE',      'MISSING'),
    ('WITH_DRIVER',       'DELIVERED_TO_RECIPIENT'),
    ('WITH_DRIVER',       'AT_WAREHOUSE'),
    ('WITH_DRIVER',       'MISSING'),
    ('MISSING',           'AT_WAREHOUSE'),
    ('MISSING',           'WITH_PICKUP_AGENT'),
    ('MISSING',           'WITH_DRIVER')
  )
$$;

-- Every change of orders.custody / custodyHolderId must (1) be an allowed transition
-- and (2) be accompanied by a custody_events row written earlier in the SAME
-- transaction that records exactly the new state and holder.
CREATE OR REPLACE FUNCTION orders_custody_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.custody IS DISTINCT FROM OLD.custody
     AND NOT custody_transition_allowed(OLD.custody, NEW.custody) THEN
    RAISE EXCEPTION 'Custody transition % -> % is not allowed (order %)', OLD.custody, NEW.custody, NEW.id
      USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.custody IS DISTINCT FROM OLD.custody OR NEW."custodyHolderId" IS DISTINCT FROM OLD."custodyHolderId")
     AND NOT EXISTS (
       SELECT 1 FROM custody_events e
        WHERE e."orderId" = NEW.id
          AND e."txId" = txid_current()
          AND e."toCustody" = NEW.custody
          AND e."fromCustody" IS NOT DISTINCT FROM OLD.custody
          AND e."toHolderId" IS NOT DISTINCT FROM NEW."custodyHolderId"
     ) THEN
    RAISE EXCEPTION 'Custody of order % changed without a custody event', NEW.id
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER orders_custody_guard BEFORE UPDATE OF custody, "custodyHolderId" ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_custody_guard();

-- Backfill: give every existing order a custody history whose latest row matches
-- its current custody (initial "registered at merchant" + one row for its current
-- state when that differs). Demo data is re-seeded with the full history anyway.
INSERT INTO custody_events (id, "orderId", "fromCustody", "toCustody", "toHolderId", "actorId", reason, "createdAt")
SELECT 'bf_' || o.id || '_0', o.id, NULL, 'AT_MERCHANT', NULL, o."createdById", 'Registered at merchant', o."createdAt"
  FROM orders o;
INSERT INTO custody_events (id, "orderId", "fromCustody", "toCustody", "toHolderId", "actorId", reason, "createdAt")
SELECT 'bf_' || o.id || '_1', o.id, 'AT_MERCHANT', o.custody, o."custodyHolderId", o."createdById",
       'Backfilled from current custody', o."updatedAt"
  FROM orders o WHERE o.custody <> 'AT_MERCHANT';
