# Business Rules, Workflow & State Machines

> Status: **Phase 0 proposal — awaiting approval.** Items marked ❓ depend on [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md).

## 1. End-to-end operational workflow

```mermaid
flowchart LR
  A[Merchant sends invoices<br/>via WhatsApp] --> B[Data entry registers orders<br/>status REGISTERED]
  B --> C[Pickup batch created<br/>for merchant]
  C --> D[Pickup employee scans<br/>at merchant]
  D -->|scanned| E[Custody: WITH_PICKUP_AGENT]
  D -->|not scanned| B
  E --> F[Warehouse receiving scan]
  F -->|received| G[Custody: AT_WAREHOUSE<br/>Financial: ELIGIBLE]
  F -->|missing| X[MISSING_IN_HANDOVER<br/>review queue]
  G --> H[Accountant calculates &<br/>approves merchant advance]
  H --> I[Advance payment recorded]
  G --> J[Dispatch batch + loading scan]
  J --> K[Custody: WITH_DRIVER<br/>status OUT_FOR_DELIVERY]
  K -->|delivered| L[COD collected<br/>by driver]
  K -->|attempted / postponed| M[Back to warehouse scan<br/>or re-dispatch]
  K -->|cancelled| N[Return flow]
  L --> O[Driver settlement<br/>with accountant]
  N --> P[Return receiving scan] --> Q[Merchant return handover scan]
  N --> R[Financial adjustment<br/>if order was prepaid] --> H
```

Advance payment (H→I) and delivery (J→L) run **in parallel**: the merchant is paid once packages are verified at the warehouse, not when delivered.

## 2. Three independent state dimensions

Every order carries three separate state fields. They are **never** merged into one status.

| Dimension | Field(s) | Answers | Changed by |
|---|---|---|---|
| Lifecycle | `status` | "What is happening with this delivery?" | Validated user actions (register, dispatch, deliver, cancel…) |
| Custody | `custody` + `custodyHolderId` | "Where is the physical package and who holds it?" | **Only** verified scans / handovers |
| Financial | `merchantFinStatus`, `codStatus` | "Has the merchant been advanced? Has COD reached the company?" | Accounting actions only |

Example combinations the system must represent:

| Situation | status | custody | merchantFinStatus | codStatus |
|---|---|---|---|---|
| In warehouse, merchant already paid, not dispatched | `IN_WAREHOUSE` | `AT_WAREHOUSE` | `ADVANCE_PAID` | `NOT_COLLECTED` |
| Cancelled, driver still holds it | `CANCELLED` | `WITH_DRIVER` | `ADVANCE_PAID` → adjustment pending | `NOT_APPLICABLE` |
| Delivered, driver hasn't settled | `DELIVERED` | `DELIVERED_TO_RECIPIENT` | `ADVANCE_PAID` | `HELD_BY_DRIVER` |

### 2.1 Lifecycle (`status`)

```mermaid
stateDiagram-v2
  [*] --> PENDING_VALIDATION: merchant-created
  [*] --> REGISTERED: staff-created
  PENDING_VALIDATION --> REGISTERED: validated
  PENDING_VALIDATION --> REJECTED
  REGISTERED --> PICKED_UP: pickup scan
  REGISTERED --> VOIDED: entered by mistake (never collected)
  PICKED_UP --> IN_WAREHOUSE: warehouse receive scan
  IN_WAREHOUSE --> OUT_FOR_DELIVERY: dispatch loading scan
  OUT_FOR_DELIVERY --> DELIVERED
  OUT_FOR_DELIVERY --> ATTEMPTED
  OUT_FOR_DELIVERY --> POSTPONED
  ATTEMPTED --> OUT_FOR_DELIVERY: retry (same shift, driver keeps it)
  ATTEMPTED --> IN_WAREHOUSE: scanned back
  POSTPONED --> IN_WAREHOUSE: scanned back
  POSTPONED --> OUT_FOR_DELIVERY: re-dispatched
  OUT_FOR_DELIVERY --> CANCELLED: return requested + confirmed
  ATTEMPTED --> CANCELLED
  POSTPONED --> CANCELLED
  IN_WAREHOUSE --> CANCELLED: merchant cancels before dispatch
  PICKED_UP --> CANCELLED
  DELIVERED --> [*]
  CANCELLED --> [*]
```

`CANCELLED` is a lifecycle outcome only. The physical return is tracked by `returnStage` (below) and custody.

Return stage (`returnStage`, only meaningful when `status = CANCELLED`):

```
NONE → RETURN_PENDING → RETURNING_TO_WAREHOUSE → RECEIVED_AT_WAREHOUSE
     → READY_FOR_MERCHANT → RETURNED_TO_MERCHANT → CLOSED
```
- `RECEIVED_AT_WAREHOUSE` requires a **return-receive scan** (scenario 16).
- `RETURNED_TO_MERCHANT` requires a **merchant-return handover scan** in a `MERCHANT_RETURN` batch.
- `CLOSED` requires the financial side to be resolved (adjustment posted/offset or none needed).

### 2.2 Custody (`custody`)

```
AT_MERCHANT ──pickup scan──▶ WITH_PICKUP_AGENT ──warehouse scan──▶ AT_WAREHOUSE
AT_WAREHOUSE ──loading scan──▶ WITH_DRIVER ──delivered──▶ DELIVERED_TO_RECIPIENT (terminal)
WITH_DRIVER ──return scan──▶ AT_WAREHOUSE
AT_WAREHOUSE ──merchant return scan──▶ RETURNED_TO_MERCHANT (terminal)
any non-terminal ──handover mismatch──▶ MISSING  (review queue; resolved to FOUND→previous holder or LOST)
```
- `custodyHolderId` = the pickup employee / driver currently responsible.
- Only scan events (or a supervisor's audited manual override with reason) change custody.
- "In transit to warehouse" = `WITH_PICKUP_AGENT` after the pickup batch is closed.

### 2.3 Financial

**Merchant side (`merchantFinStatus`)**
```
NOT_ELIGIBLE → ELIGIBLE (warehouse verified, not cancelled)
ELIGIBLE → IN_ADVANCE_DRAFT → ADVANCE_APPROVED → ADVANCE_PAID
                  (removed from draft → ELIGIBLE)
ADVANCE_APPROVED|ADVANCE_PAID + cancelled → ADJUSTMENT_PENDING → ADJUSTED
ELIGIBLE + cancelled → NOT_ELIGIBLE (never advanced, no reversal needed; return fee rule may still apply ❓)
```
Advance-level status is separate: `DRAFT (calculated) → APPROVED → PARTIALLY_PAID → PAID`, or `VOIDED` (only from DRAFT/APPROVED with no payments; via reversal journal if approved).

**COD side (`codStatus`)**
```
NOT_COLLECTED → HELD_BY_DRIVER (delivered) → SETTLED (driver settlement confirmed)
NOT_COLLECTED → NOT_APPLICABLE (cancelled)
```

## 3. Stage rules

### 3.1 Order registration
- Required: merchant, customer name, phone, address, area, COD amount, currency, barcode (or "generate internal label").
- Delivery fee is **resolved and snapshotted onto the order** at creation (order override > merchant+zone rule > merchant rule > zone rule > global default $5). Changing the default never touches existing orders.
- Barcode uniqueness: unique per **(merchant, barcode)**; global lookup warns if the same code exists for another merchant ❓.
- Duplicate detection on save (same merchant + barcode) and soft warning on same merchant + phone + amount within 48h.
- Editable freely while `REGISTERED`. After `IN_WAREHOUSE`: COD/fee changes require Ops Manager + reason; after advance approval, a COD change automatically creates a financial adjustment.

### 3.2 Pickup
- A pickup batch = one merchant, one pickup employee, the list of expected orders (all `REGISTERED` orders for that merchant by default, editable).
- Scans: `OK`, `DUPLICATE` (idempotent, no state change), `UNKNOWN` (logged with raw code), `WRONG_MERCHANT`.
- Closing the batch shows Expected / Scanned / Missing; the employee must review missing items and confirm. Missing orders stay `REGISTERED` at the merchant for the next pickup.
- **A pickup scan never makes an order eligible for advance.**

### 3.3 Warehouse receiving
- A receipt session links to one or more closed pickup batches; expected = orders `WITH_PICKUP_AGENT` from those batches.
- Results: received, missing (expected but not scanned at close → `MISSING`, review queue), unexpected (scanned but not in the batches → flagged, still received if state allows), duplicate.
- Receiving sets custody `AT_WAREHOUSE`, status `IN_WAREHOUSE`, `merchantFinStatus = ELIGIBLE`.

### 3.4 Dispatch
- Dispatch batch = one driver, a set of `AT_WAREHOUSE` orders (filter by area/merchant, bulk select).
- Orders become `OUT_FOR_DELIVERY` + `WITH_DRIVER` **only when the loading scan confirms them**, not when assigned.
- Unscanned assigned orders stay in warehouse and are flagged on the batch. Printable manifest (PDF).

### 3.5 Delivery (driver)
- Allowed driver actions: Delivered, Attempted (reason), Postponed (new date), Return requested (reason), Note, Call, Maps, WhatsApp.
- Delivered records: timestamp, driver, COD expected (read-only), COD collected, payment method, currency ❓.
- If collected ≠ expected, the driver must pick a reason; the order goes to `discrepancyStatus = PENDING_REVIEW`. The driver **cannot** edit the expected COD. Approved discrepancies create a merchant adjustment (if the merchant was over-advanced) or a driver shortage.
- Cancellation: driver submits "return requested"; Ops/merchant confirmation sets `CANCELLED` ❓ (configurable: auto-confirm for certain reasons).

### 3.6 Returns
- Cancelled orders held by drivers must be scanned into a `RETURN_RECEIPT` batch at the warehouse.
- Return to merchant happens via a `MERCHANT_RETURN` batch (often combined with a new pickup at the same merchant — two batches, same trip).
- Missing return detection: cancelled orders with custody `WITH_DRIVER` older than N hours appear in the attention list and block the driver's settlement from being marked "clean".

### 3.7 Driver settlement
- One open settlement per driver at a time. It includes all deliveries with `codStatus = HELD_BY_DRIVER` not yet in a confirmed settlement (DB unique: a delivery belongs to at most one settlement).
- Accountant enters cash received per currency (and verifies non-cash payments). System computes expected vs received → shortage/overage.
- Confirmation posts journals; shortages become a receivable from the driver (carried forward), never silently dropped. Write-offs need Super Admin approval.

## 4. Non-negotiable rules (enforced in code + DB)

| # | Rule | Enforcement |
|---|---|---|
| R1 | No duplicate financial posting | Unique `JournalEntry.idempotencyKey` |
| R2 | No double settlement | Unique `SettlementItem.deliveryId` (active settlements) |
| R3 | No unauthorized COD changes | Permission + state check; drivers have no COD-edit permission; audit log |
| R4 | No duplicate warehouse receipt | Unique `(batchId, orderId)` + custody state machine |
| R5 | No silent modification of advances | Approved advances immutable; journal tables append-only (trigger) |
| R6 | Merchant data isolation | `scope(ctx)` + integration tests |
| R7 | No dispatch of unverified packages | Loading scan requires custody `AT_WAREHOUSE` |
| R8 | No offset without reason + authorization | Adjustment requires reason, approver ≠ requester for manual ones |
| R9 | WhatsApp = "initiated" only | No "sent" state exists |
| R10 | No deletion of settled financial records | No delete endpoints; reversal journals only |
| R11 | USD and LBP never summed | `Money` type throws on cross-currency arithmetic; FX only via explicit conversion journal with rate |
| R12 | Pickup scan never authorizes payment | Eligibility derived only from warehouse receipt |
