# Database Design

> Status: **Phase 1–4 subset implemented** in `prisma/schema.prisma` and the migrations `*_init`, `*_integrity_guards`, `*_custody_scanning`, `*_dispatch_delivery_returns` and `*_backfill_cod_collected`.
>
> **Implemented tables:** users, sessions, driver_profiles, merchants, zones, fee_rules, settings, orders, order_events, **custody_events**, batches, batch_items, scan_events, **order_imports**, accounts, journal_entries, ledger_lines, audit_logs.
>
> **Added in Phase 2 + 3 (`*_custody_scanning`):**
> - **`custody_events`** (append-only): orderId, from/to custody, from/to holder, actor, batch, scanEventId (unique), reason, `txId` (default `txid_current()`).
> - **`order_imports`:** idempotency key (unique), file name, merchant, row and created counts, created by.
> - **`orders`:** `importId`.
> - **`batches`:** `closedById`, `closeNote`, `receivedInId` (pickup → the receipt that verified it).
> - **`scan_events`:** `message` (the explanation shown to the scanner, replayed on retry); new result `AMBIGUOUS`.
> - **Guards:**
>   - `orders_custody_guard` trigger: allowed custody transitions only, and only with a custody event written in the same transaction.
>   - `custody_events` append-only trigger.
>   - Partial unique index: one OPEN pickup batch per merchant.
>   - CHECK constraints: pickup batches have a merchant; OPEN ⇔ `closedAt IS NULL`; `receivedInId` only on pickups.
> - **Backfill:** existing orders received an initial custody history so that "latest custody event = current custody" holds for every order.
>
> **Added in Phase 4 (`*_dispatch_delivery_returns`, `*_backfill_cod_collected`):**
> - **`delivery_attempts`** (append-only): clientActionId (unique), order, driver, recorded by, dispatch batch, outcome (`DELIVERED` / `FAILED` / `POSTPONED` / `CANCEL_REQUESTED`), reason, note, currency, expected and collected COD, postponed-until.
> - **`orders`:** `assignedBatchId` (open dispatch run), `attemptCount`, `postponedUntil`, `codCollected`, `codDiscrepancy`, `cancelRequestedAt` / `cancelRequestedById` / `cancelRequestReason`, `returnedAt`.
> - **`scan_events`:** new result `WRONG_BATCH`.
> - **Guards:** one open `DISPATCH` and one open `RETURN_RECEIPT` per driver, one open `MERCHANT_RETURN` per merchant (partial unique indexes); dispatch and check-in batches need a driver, handovers a merchant (CHECK); collected COD ≥ 0; a delivered attempt must record the cash collected; a delivered order must have `codCollected` (pre-Phase-4 deliveries were backfilled with collected = expected).
>
> **Added in Phase 5 (`*_accounting_core`):** `merchant_advances` (+ `merchant_advance_items`, `advance_payments`), `financial_adjustments` (+ `adjustment_allocations`), `driver_settlements` (+ `driver_settlement_items`). Guards: partial unique indexes (one active advance / settlement per order, one draft advance per merchant + currency, one open settlement per driver + currency), amount CHECKs, append-only payments and allocations, triggers freezing the items of approved advances and confirmed settlements. See FINANCIAL_ACCOUNTING.md.
>
> **Planned later:** WhatsAppAction, MessageTemplate, ExchangeRate, Attachment.
>
> **Changes made during implementation:**
> - `Account.code` is a unique string key (e.g. `MERCHANT:<id>:USD`). PostgreSQL treats NULLs as distinct, so a unique `(type, ownerId, currency)` would not work for accounts without an owner.
> - `JournalEntry.payloadHash` detects reuse of an idempotency key with a different payload.
> - `LedgerLine.currency` is denormalised so the balance trigger can group by it.
> - `Order` gains `pickupAgentId`, `driverId`, stage timestamps, `feeSource`, `version` and `isDemo`.

## 1. Refinements over the initial entity list

| Initial idea | Refined to | Why |
|---|---|---|
| PickupBatches, WarehouseReceipts, DispatchBatches, ReturnBatches (+ items each) | **One `Batch` + `BatchItem`** with `type` enum | Same shape (expected list, scans, progress, close); one scan engine and one UI component serve all five flows |
| OrderStatusHistory + parts of AuditLogs | **`OrderEvent`** (per-order timeline) + **`AuditLog`** (system-wide privileged actions) | Timeline is merchant-visible; audit log is internal |
| MerchantLedgerEntries, CashReceipts, driver balances | **`Account` + `JournalEntry` + `LedgerLine`** (double-entry) | One mechanism for all money; per-currency balancing |
| Roles + Permissions tables | **Role enum + code-defined permission matrix** (v1) | Fixed roles; safer and simpler. Per-user overrides = phase 2 |
| Drivers, Employees | **`User`** with role + optional `DriverProfile` | One identity/auth model |
| DeliveryFeeRules | **`FeeRule`** with scope + effective dates; fee snapshotted on order | Historical fees never change |

## 2. ERD

```mermaid
erDiagram
  User ||--o{ Session : has
  User ||--o| DriverProfile : "is driver"
  Merchant ||--o{ User : "merchant users"
  Merchant ||--o{ Order : owns
  Zone ||--o{ Order : "delivered to"
  Order ||--o{ OrderEvent : timeline
  Order ||--o{ Attachment : files
  Order ||--o{ BatchItem : "appears in"
  Batch ||--o{ BatchItem : contains
  Batch ||--o{ ScanEvent : records
  ScanEvent }o--o| Order : resolves
  Order ||--o{ DeliveryAttempt : attempts
  User ||--o{ DeliveryAttempt : "driver"
  Merchant ||--o{ MerchantAdvance : receives
  MerchantAdvance ||--o{ AdvanceItem : includes
  AdvanceItem }o--|| Order : for
  MerchantAdvance ||--o{ AdvancePayment : paid_by
  Merchant ||--o{ FinancialAdjustment : has
  FinancialAdjustment ||--o{ AdjustmentAllocation : "offset via"
  AdjustmentAllocation }o--|| MerchantAdvance : "applied to"
  User ||--o{ DriverSettlement : "driver"
  DriverSettlement ||--o{ SettlementItem : covers
  SettlementItem ||--|| DeliveryAttempt : settles
  DriverSettlement ||--o{ CashReceipt : received
  Account ||--o{ LedgerLine : lines
  JournalEntry ||--|{ LedgerLine : "balanced lines"
  JournalEntry |o--o| JournalEntry : reverses
  Order ||--o{ WhatsAppAction : contacts
  FeeRule }o--o| Merchant : "scoped to"
  FeeRule }o--o| Zone : "scoped to"
```

## 3. Entities

### Identity & access
- **User** — id, name, phone, email?, passwordHash, role (`SUPER_ADMIN | OPS_MANAGER | DATA_ENTRY | PICKUP | WAREHOUSE | DRIVER | ACCOUNTANT | MERCHANT`), merchantId? (required iff role = MERCHANT, CHECK constraint), locale, isActive, lastLoginAt.
- **Session** — tokenHash (unique), userId, expiresAt, ip, userAgent.
- **DriverProfile** — userId (PK), vehicle, defaultZones, isAvailable.

### Master data
- **Merchant** — code (unique, short, e.g. `ALS`), name, contact, phone, defaultCurrency, returnFeePolicy (+ params), status.
- **Zone** — name (en/ar), region (Beirut, Mount Lebanon, North, South, Bekaa, Nabatieh, Akkar, Baalbek-Hermel), parentId.
- **FeeRule** — scope (`GLOBAL | ZONE | MERCHANT | MERCHANT_ZONE`), merchantId?, zoneId?, currency, amount, effectiveFrom, effectiveTo.
- **ExchangeRate** — date, usdToLbp `NUMERIC(14,2)`, setById. (Rate used is also copied onto any journal that uses it.)
- **Setting** — key (PK), value JSONB, updatedBy.

### Orders
- **Order** — id (cuid), `trackingCode` (internal, unique, human-friendly e.g. `DL-24-000123`), merchantId, `barcode`, externalRef, customerName, phone (E.164), phone2?, address, zoneId, cityText, `codAmount NUMERIC(18,2)`, `currency`, `deliveryFee NUMERIC(18,2)` (snapshot), feeRuleId?, notes, source (`STAFF | MERCHANT_PORTAL | IMPORT`), `status`, `returnStage`, `custody`, `custodyHolderId?`, `merchantFinStatus`, `codStatus`, `discrepancyStatus`, `version INT`, createdById, timestamps.
- **OrderEvent** — orderId, type, fromState/toState (per dimension), actorId, batchId?, payload JSONB, at. Append-only.
- **Attachment** — ownerType, ownerId, path, mime, size, uploadedBy.

### Operations
- **Batch** — `code` (unique, e.g. `PK-20261028-004`), `type` (`PICKUP | WAREHOUSE_RECEIPT | DISPATCH | RETURN_RECEIPT | MERCHANT_RETURN`), merchantId? (pickup/merchant-return), assigneeId (pickup employee/driver), status (`OPEN | CLOSED | CANCELLED`), openedBy/closedBy/at, parentBatchIds (receipt ← pickups).
- **BatchItem** — batchId, orderId, `expected BOOL`, `scannedAt?`, scannedById?, `result` (`PENDING | SCANNED | MISSING | UNEXPECTED`), resolvedNote.
- **ScanEvent** — `clientScanId` (unique), batchId, rawCode, orderId?, result (`OK | DUPLICATE | UNKNOWN | WRONG_MERCHANT | NOT_EXPECTED | INVALID_STATE`), userId, device, at. Every scan is kept, including failures.
- **DeliveryAttempt** — orderId, driverId, dispatchBatchId, outcome (`DELIVERED | ATTEMPTED | POSTPONED | RETURN_REQUESTED`), reason, notes, postponedTo?, codExpected, codCollected?, collectedCurrency?, fxRate?, paymentMethod?, at.
- **WhatsAppAction** — orderId, templateKey, phone, locale, initiatedById, at. (Status is implicitly "initiated" — there is no "sent".)
- **MessageTemplate** — key, locale, body, isActive.

### Finance
- **Account** — type (`MERCHANT | DRIVER | CASHBOX | WALLET | COD_CLEARING | REVENUE_DELIVERY | REVENUE_RETURN | FX | WRITE_OFF`), ownerId?, currency; unique (type, ownerId, currency).
- **JournalEntry** — `idempotencyKey` (unique), type, sourceType, sourceId, memo, fxRate?, reversesId? (unique — a journal can be reversed once), postedById, postedAt.
- **LedgerLine** — journalId, accountId, `amount NUMERIC(18,2)` (+debit / −credit), orderId? (for statement drill-down).
- **MerchantAdvance** — code, merchantId, currency, status, grossCod, totalFees, totalOffsets, netPayable, calculatedBy/at, approvedBy/at, voidedBy/at/reason, approvalJournalId.
- **AdvanceItem** — advanceId, orderId, cod, fee, `activeKey` (= orderId while advance not voided, else NULL; unique → order in at most one live advance).
- **AdvancePayment** — advanceId, amount, method (`CASH | WHISH | OMT | BANK`), reference, `idempotencyKey` (unique), paidById, paidAt, journalId.
- **FinancialAdjustment** — code, merchantId, currency, type, amount, remaining (derived & checked), reason, policySnapshot JSONB, orderIds, status, requestedBy, approvedBy, journalId.
- **AdjustmentAllocation** — adjustmentId, advanceId, amount; unique (adjustmentId, advanceId).
- **DriverSettlement** — code, driverId, status (`OPEN | CONFIRMED | VOIDED`), per-currency expected/received/difference (child rows), openedBy, confirmedBy/at, journalId.
- **SettlementItem** — settlementId, deliveryAttemptId, `activeKey` unique (no double settlement).
- **CashReceipt** — settlementId, currency, amount, method, reference.

### Audit
- **AuditLog** — actorId, action, entityType, entityId, before JSONB, after JSONB, ip, userAgent, at. Append-only.

## 4. Constraints & indexes (beyond PK/FK)

| Purpose | Constraint / index |
|---|---|
| Barcode uniqueness | `UNIQUE (merchant_id, barcode)`; index `(barcode)` for global scan lookup |
| One live advance per order | `UNIQUE (active_key)` on `advance_items` |
| No double settlement | `UNIQUE (active_key)` on `settlement_items` |
| Scan idempotency | `UNIQUE (client_scan_id)` on `scan_events`; `UNIQUE (batch_id, order_id)` on `batch_items` |
| No duplicate posting | `UNIQUE (idempotency_key)` on `journal_entries`, `advance_payments` |
| Money sanity | `CHECK (cod_amount >= 0)`, `CHECK (delivery_fee >= 0)`, `CHECK (amount > 0)` on payments/allocations |
| Merchant users | `CHECK ((role = 'MERCHANT') = (merchant_id IS NOT NULL))` |
| One open settlement per driver | partial unique `(driver_id) WHERE status = 'OPEN'` (raw SQL migration) |
| Append-only | `BEFORE UPDATE OR DELETE` trigger raising an exception on `journal_entries`, `ledger_lines`, `order_events`, `audit_logs`, `scan_events`, `custody_events` |
| Custody integrity | `orders_custody_guard` (BEFORE UPDATE OF custody, custodyHolderId): transition must be allowed by `custody_transition_allowed()` and a `custody_events` row with the same `txId`, from-state, to-state and holder must exist |
| One open pickup per merchant | partial unique `batches(merchantId) WHERE type='PICKUP' AND status='OPEN'` |
| Import idempotency | `UNIQUE (idempotency_key)` on `order_imports` |
| Balanced journals | deferred constraint trigger: Σ amount per (journal, currency) = 0 |
| Hot paths | `orders(merchant_id, status, created_at DESC)`, `orders(custody, custody_holder_id)`, `orders(zone_id, status)`, `orders(phone)`, `ledger_lines(account_id, journal_id)`, `batch_items(batch_id, result)`, `delivery_attempts(driver_id, at)` |

## 5. Concurrency

- Scans & state changes: `SELECT … FOR UPDATE` on the order row inside the transaction; state machine validated after the lock. **(Implemented.)** Scans also take `FOR SHARE` on the batch, and closing takes `FOR UPDATE`, so a close never interleaves with an in-flight scan. Batch codes are generated under a transaction-scoped advisory lock per prefix and day.
- Advance approval/payment, settlement confirmation: lock the advance/settlement row; check status; post journal with idempotency key — a racing duplicate fails on the unique constraint and returns the existing result.
- Non-critical edits (order address etc.): optimistic `version` check → "This order was changed by someone else, reload".

## 6. Money types

`NUMERIC(18,2)` for all amounts (LBP stored with `.00`; displayed without decimals). Prisma maps to `Decimal`; we never convert to JS `number` for arithmetic.
