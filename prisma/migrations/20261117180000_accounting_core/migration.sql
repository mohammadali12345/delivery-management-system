-- CreateEnum
CREATE TYPE "AdvanceStatus" AS ENUM ('DRAFT', 'APPROVED', 'PARTIALLY_PAID', 'PAID', 'VOIDED');

-- CreateEnum
CREATE TYPE "AdjustmentType" AS ENUM ('CANCELLATION_REVERSAL', 'RETURN_FEE', 'COD_DISCREPANCY', 'MANUAL_CHARGE', 'MANUAL_CREDIT');

-- CreateEnum
CREATE TYPE "AdjustmentStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'PARTIALLY_OFFSET', 'FULLY_OFFSET', 'SETTLED_DIRECTLY');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('OPEN', 'CONFIRMED', 'VOIDED');

-- CreateTable
CREATE TABLE "merchant_advances" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "currency" "Currency" NOT NULL,
    "status" "AdvanceStatus" NOT NULL DEFAULT 'DRAFT',
    "grossCod" DECIMAL(18,2) NOT NULL,
    "fees" DECIMAL(18,2) NOT NULL,
    "offsets" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "netPayable" DECIMAL(18,2) NOT NULL,
    "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "journalId" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "merchant_advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "merchant_advance_items" (
    "id" TEXT NOT NULL,
    "advanceId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "codAmount" DECIMAL(18,2) NOT NULL,
    "deliveryFee" DECIMAL(18,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "merchant_advance_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advance_payments" (
    "id" TEXT NOT NULL,
    "clientPaymentId" TEXT NOT NULL,
    "advanceId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "paidById" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "journalId" TEXT NOT NULL,

    CONSTRAINT "advance_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "financial_adjustments" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "currency" "Currency" NOT NULL,
    "type" "AdjustmentType" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "orderId" TEXT,
    "status" "AdjustmentStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "policy" JSONB,
    "requestedById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "journalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adjustment_allocations" (
    "id" TEXT NOT NULL,
    "adjustmentId" TEXT NOT NULL,
    "advanceId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adjustment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "driver_settlements" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "currency" "Currency" NOT NULL,
    "status" "SettlementStatus" NOT NULL DEFAULT 'OPEN',
    "expectedAmount" DECIMAL(18,2) NOT NULL,
    "receivedAmount" DECIMAL(18,2),
    "difference" DECIMAL(18,2),
    "note" TEXT,
    "preparedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "journalId" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,

    CONSTRAINT "driver_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "driver_settlement_items" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "driver_settlement_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "merchant_advances_code_key" ON "merchant_advances"("code");

-- CreateIndex
CREATE UNIQUE INDEX "merchant_advances_journalId_key" ON "merchant_advances"("journalId");

-- CreateIndex
CREATE INDEX "merchant_advances_merchantId_status_idx" ON "merchant_advances"("merchantId", "status");

-- CreateIndex
CREATE INDEX "merchant_advance_items_advanceId_idx" ON "merchant_advance_items"("advanceId");

-- CreateIndex
CREATE INDEX "merchant_advance_items_orderId_idx" ON "merchant_advance_items"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "advance_payments_clientPaymentId_key" ON "advance_payments"("clientPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "advance_payments_journalId_key" ON "advance_payments"("journalId");

-- CreateIndex
CREATE INDEX "advance_payments_advanceId_idx" ON "advance_payments"("advanceId");

-- CreateIndex
CREATE UNIQUE INDEX "financial_adjustments_code_key" ON "financial_adjustments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "financial_adjustments_journalId_key" ON "financial_adjustments"("journalId");

-- CreateIndex
CREATE INDEX "financial_adjustments_merchantId_status_idx" ON "financial_adjustments"("merchantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "adjustment_allocations_adjustmentId_advanceId_key" ON "adjustment_allocations"("adjustmentId", "advanceId");

-- CreateIndex
CREATE UNIQUE INDEX "driver_settlements_code_key" ON "driver_settlements"("code");

-- CreateIndex
CREATE UNIQUE INDEX "driver_settlements_journalId_key" ON "driver_settlements"("journalId");

-- CreateIndex
CREATE INDEX "driver_settlements_driverId_status_idx" ON "driver_settlements"("driverId", "status");

-- CreateIndex
CREATE INDEX "driver_settlement_items_settlementId_idx" ON "driver_settlement_items"("settlementId");

-- CreateIndex
CREATE INDEX "driver_settlement_items_orderId_idx" ON "driver_settlement_items"("orderId");

-- AddForeignKey
ALTER TABLE "merchant_advances" ADD CONSTRAINT "merchant_advances_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_advances" ADD CONSTRAINT "merchant_advances_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_advances" ADD CONSTRAINT "merchant_advances_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_advance_items" ADD CONSTRAINT "merchant_advance_items_advanceId_fkey" FOREIGN KEY ("advanceId") REFERENCES "merchant_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "merchant_advance_items" ADD CONSTRAINT "merchant_advance_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advance_payments" ADD CONSTRAINT "advance_payments_advanceId_fkey" FOREIGN KEY ("advanceId") REFERENCES "merchant_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advance_payments" ADD CONSTRAINT "advance_payments_paidById_fkey" FOREIGN KEY ("paidById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_adjustments" ADD CONSTRAINT "financial_adjustments_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "merchants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_adjustments" ADD CONSTRAINT "financial_adjustments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_adjustments" ADD CONSTRAINT "financial_adjustments_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_adjustments" ADD CONSTRAINT "financial_adjustments_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_allocations" ADD CONSTRAINT "adjustment_allocations_adjustmentId_fkey" FOREIGN KEY ("adjustmentId") REFERENCES "financial_adjustments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adjustment_allocations" ADD CONSTRAINT "adjustment_allocations_advanceId_fkey" FOREIGN KEY ("advanceId") REFERENCES "merchant_advances"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_settlements" ADD CONSTRAINT "driver_settlements_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_settlements" ADD CONSTRAINT "driver_settlements_preparedById_fkey" FOREIGN KEY ("preparedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_settlements" ADD CONSTRAINT "driver_settlements_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_settlement_items" ADD CONSTRAINT "driver_settlement_items_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "driver_settlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_settlement_items" ADD CONSTRAINT "driver_settlement_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── Phase 5 guards (hand-written) ───────────────────────────────────────────

-- An order is in at most one active advance and one active driver settlement.
CREATE UNIQUE INDEX merchant_advance_items_one_active_per_order ON merchant_advance_items ("orderId") WHERE active;
CREATE UNIQUE INDEX driver_settlement_items_one_active_per_order ON driver_settlement_items ("orderId") WHERE active;

-- At most one draft advance per merchant and currency, one open settlement per driver and currency.
CREATE UNIQUE INDEX merchant_advances_one_draft ON merchant_advances ("merchantId", currency) WHERE status = 'DRAFT';
CREATE UNIQUE INDEX driver_settlements_one_open ON driver_settlements ("driverId", currency) WHERE status = 'OPEN';

-- Amount sanity.
ALTER TABLE merchant_advances ADD CONSTRAINT merchant_advances_amounts CHECK (
  "grossCod" >= 0 AND fees >= 0 AND offsets >= 0 AND "paidAmount" >= 0
  AND "netPayable" = "grossCod" - fees - offsets
  AND "paidAmount" <= GREATEST("netPayable", 0));
-- Approved / paid advances always reference their journal; drafts never do.
ALTER TABLE merchant_advances ADD CONSTRAINT merchant_advances_journal CHECK (
  (status IN ('APPROVED', 'PARTIALLY_PAID', 'PAID')) = ("journalId" IS NOT NULL) OR status = 'VOIDED');
ALTER TABLE merchant_advance_items ADD CONSTRAINT merchant_advance_items_amounts CHECK ("codAmount" >= 0 AND "deliveryFee" >= 0);
ALTER TABLE advance_payments ADD CONSTRAINT advance_payments_positive CHECK (amount > 0);
ALTER TABLE adjustment_allocations ADD CONSTRAINT adjustment_allocations_positive CHECK (amount > 0);
ALTER TABLE financial_adjustments ADD CONSTRAINT financial_adjustments_non_zero CHECK (amount <> 0);
ALTER TABLE financial_adjustments ADD CONSTRAINT financial_adjustments_reason CHECK (length(trim(reason)) >= 3);
ALTER TABLE driver_settlements ADD CONSTRAINT driver_settlements_amounts CHECK (
  "expectedAmount" >= 0 AND ("receivedAmount" IS NULL OR "receivedAmount" >= 0)
  AND (status <> 'CONFIRMED' OR ("receivedAmount" IS NOT NULL AND "journalId" IS NOT NULL AND difference = "receivedAmount" - "expectedAmount")));
ALTER TABLE driver_settlement_items ADD CONSTRAINT driver_settlement_items_amount CHECK (amount >= 0);

-- Payments are a permanent record (corrections are reversal journals).
CREATE TRIGGER advance_payments_append_only BEFORE UPDATE OR DELETE ON advance_payments
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER adjustment_allocations_append_only BEFORE UPDATE OR DELETE ON adjustment_allocations
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- Items of an approved advance or confirmed settlement are frozen.
CREATE OR REPLACE FUNCTION frozen_advance_items() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "AdvanceStatus";
BEGIN
  SELECT status INTO st FROM merchant_advances WHERE id = COALESCE(NEW."advanceId", OLD."advanceId");
  IF st NOT IN ('DRAFT') AND NOT (TG_OP = 'UPDATE' AND st = 'VOIDED') THEN
    RAISE EXCEPTION 'Items of a % advance cannot be changed', st USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER merchant_advance_items_frozen BEFORE UPDATE OR DELETE ON merchant_advance_items
  FOR EACH ROW EXECUTE FUNCTION frozen_advance_items();

CREATE OR REPLACE FUNCTION frozen_settlement_items() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st "SettlementStatus";
BEGIN
  SELECT status INTO st FROM driver_settlements WHERE id = COALESCE(NEW."settlementId", OLD."settlementId");
  IF st = 'CONFIRMED' THEN
    RAISE EXCEPTION 'Items of a confirmed settlement cannot be changed' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER driver_settlement_items_frozen BEFORE UPDATE OR DELETE ON driver_settlement_items
  FOR EACH ROW EXECUTE FUNCTION frozen_settlement_items();
