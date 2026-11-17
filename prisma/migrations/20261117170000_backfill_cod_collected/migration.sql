-- Deliveries recorded before Phase 4 had no way to record the cash collected, and
-- no discrepancy could be reported: the expected COD is what was collected.
UPDATE orders SET "codCollected" = "codAmount"
 WHERE status = 'DELIVERED' AND "codCollected" IS NULL;

-- From now on every delivered order records the cash collected.
ALTER TABLE orders ADD CONSTRAINT orders_delivered_has_cod_collected
  CHECK (status <> 'DELIVERED' OR "codCollected" IS NOT NULL);
