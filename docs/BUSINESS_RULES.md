# Business Rules, Workflow & State Machines

> Status: **§2.2 custody, §3.1 registration, §3.2 pickup, §3.3 warehouse receiving (Phase 2 + 3) and §3.4 dispatch, §3.5 delivery, §3.6 returns (Phase 4) are implemented** — see the "Implemented" notes in those sections. Every financial rule remains a proposal. Items marked ❓ depend on [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md).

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
  ATTEMPTED --> POSTPONED: customer sets a new date
  POSTPONED --> ATTEMPTED: new date missed
  OUT_FOR_DELIVERY --> IN_WAREHOUSE: checked back in without an outcome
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
any non-terminal ──handover mismatch──▶ MISSING  (review queue)
MISSING ──scan in a receipt / check-in, or supervisor "mark found"──▶ AT_WAREHOUSE
MISSING ──supervisor "declare lost"──▶ LOST (terminal; holder kept = last responsible)
DELIVERED_TO_RECIPIENT ──supervisor "undo delivery" (before settlement)──▶ WITH_DRIVER
```
- `custodyHolderId` = the pickup employee / driver currently responsible.
- Only scan events (or a supervisor's audited manual override with reason) change custody.
- "In transit to warehouse" = `WITH_PICKUP_AGENT` after the pickup batch is closed.

**Implemented (Phase 3):**
- Every movement writes an append-only `custody_events` row: from/to state, previous and new holder, actor, batch, scan, reason.
- The database enforces this independently of the app. A trigger on `orders` refuses any change of `custody` or `custodyHolderId` that is not an allowed transition, or that has no matching custody event written in the same transaction.
- A package that goes `MISSING` keeps its last holder (the pickup employee), so the missing queue shows who was last responsible.
- Inventory and "in warehouse" counts come from custody, never from lifecycle status alone.
- **Supervisor resolution (implemented):** an Operations Manager or Super Admin can mark a missing package **found** (it is in the warehouse now) or **declare it lost** (lifecycle and custody `LOST`, final). Both need a reason and write a custody event, a timeline entry and an audit record. A lost package that was already advanced is flagged `ADJUSTMENT_PENDING`; nothing is reversed automatically (what the merchant is owed is OPEN_QUESTIONS #20).
- **Undo delivery (implemented):** a delivery recorded by mistake can be undone by an Operations Manager or Super Admin while its cash is not in a settlement. The package returns to the same driver as `OUT_FOR_DELIVERY`, COD goes back to `NOT_COLLECTED`, and the original delivery attempt stays in the history.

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

**Implemented (Phase 2):**
- **Contact and delivery details** (name, phones, address, area, city, notes, reference) can be edited by data entry and ops until the order is final.
- **Merchant, barcode and currency** can change only before pickup (`REGISTERED` / `PENDING_VALIDATION`, still at the merchant). The merchant cannot change while the order is expected in an open pickup batch.
- **COD amount and fee override:** editable freely before pickup. After collection they need `orders.edit_financial` (ops / super admin) and a written reason, and only while `merchantFinStatus` is `NOT_ELIGIBLE` or `ELIGIBLE`. Once an advance is drafted they are locked, because that will need a financial adjustment (Phase 5).
- The fee is re-resolved when the merchant, area or currency changes before pickup. After pickup the snapshotted fee stays unless explicitly overridden.
- Every edit uses an optimistic `version` check ("changed by someone else — reload"), writes a before/after audit entry and adds a timeline event.
- **Void:** only `REGISTERED` orders still at the merchant, with a reason. The order is removed from any open pickup list. No accounting effect, because nothing was collected or advanced.
- **Validate / reject** for `PENDING_VALIDATION` orders; a rejection needs a reason.
- **Bulk import (CSV / XLSX):**
  - Columns are recognised by name (English, and some Arabic headers). Limits: 1,000 rows and 2 MB.
  - Every row is validated with the same rules as manual entry. Duplicates are caught both within the file and against existing orders.
  - The file is validated again on the server at commit. Only valid rows are created; the rest are reported and skipped.
  - An idempotency key prevents a double submit from importing twice.
  - Imported orders have source `IMPORT` and link to an `order_imports` record.
- **Bulk actions on the order list:** CSV export of the selection (formula-safe) and bulk void, which skips anything already collected.

### 3.2 Pickup
- A pickup batch = one merchant, one pickup employee, the list of expected orders (all `REGISTERED` orders for that merchant by default, editable).
- Scans: `OK`, `DUPLICATE` (idempotent, no state change), `UNKNOWN` (logged with raw code), `WRONG_MERCHANT`.
- Closing the batch shows Expected / Scanned / Missing; the employee must review missing items and confirm. Missing orders stay `REGISTERED` at the merchant for the next pickup.
- **A pickup scan never makes an order eligible for advance.**

**Implemented (Phase 3):**
- **One open pickup batch per merchant.** This is enforced by a partial unique index, so an order can never be expected in two open pickups.
- Opening a batch requires a merchant and an assignee who is an active pickup employee. Pickup employees can open, scan and close only their own batches. "Refresh expected" adds orders registered after the batch was opened.
- **Scan results:**
  - `OK`: expected order → collected.
  - `NOT_EXPECTED`: a registered order of this merchant that was not on the list → collected and added.
  - `DUPLICATE`: already scanned in this batch; nothing changes.
  - `WRONG_MERCHANT`: the code belongs only to another merchant; nothing changes.
  - `UNKNOWN`: not registered; logged with the raw code, nothing changes.
  - `INVALID_STATE`: e.g. awaiting validation, voided, or already collected elsewhere.
  - `AMBIGUOUS`: the code matches several orders; scan the tracking label.
- Codes are resolved **only within the batch's merchant**, so another merchant's identical barcode is never picked up silently.
- Accepted scans set custody `WITH_PICKUP_AGENT` (holder = the assigned pickup employee) and lifecycle `PICKED_UP`, and record `pickupAgentId` and `pickedUpAt`.
- **Closing** shows Expected / Collected / Not scanned and requires a note when anything was not scanned. Unscanned items are marked "not scanned" on the batch; they stay at the merchant and are expected again next time. A batch where nothing was collected is recorded as `CANCELLED`. Closed batches never reopen.

### 3.3 Warehouse receiving
- A receipt session links to one or more closed pickup batches; expected = orders `WITH_PICKUP_AGENT` from those batches.
- Results: received, missing (expected but not scanned at close → `MISSING`, review queue), unexpected (scanned but not in the batches → flagged, still received if state allows), duplicate.
- Receiving sets custody `AT_WAREHOUSE`, status `IN_WAREHOUSE`, `merchantFinStatus = ELIGIBLE`.

**Implemented (Phase 3):**
- **Opening a receipt:** a receipt is opened for one or more **closed** pickup batches. Each pickup batch can be taken into only one receipt.
  - Expected = every package those batches collected that is still `WITH_PICKUP_AGENT`.
  - A receipt with no batches is an **exceptions receipt**: for found or stray packages, where everything is "not expected".
- **Resolving codes:** expected orders are preferred. A barcode shared by several merchants is resolved only if exactly one of them is expected; otherwise the result is `AMBIGUOUS` and nothing moves.
- **What is rejected:** a package with no pickup scan (`AT_MERCHANT`), or one already in the warehouse, is rejected with an explanation.
- **Accepted scans:**
  - Custody becomes `AT_WAREHOUSE` (no holder), lifecycle `IN_WAREHOUSE`, `receivedAt` is recorded and `merchantFinStatus` goes `NOT_ELIGIBLE → ELIGIBLE`.
  - **This is an eligibility flag only. Nothing is calculated, approved, paid or posted to the ledger** (advances wait for OPEN_QUESTIONS #1–#8).
  - Scanning a `MISSING` package records it as **found**.
- **Closing** requires a note when anything was not received. Unreceived packages become custody `MISSING` and enter the missing-packages queue.
- **Scanning engine (all flows):**
  - Every scan carries a client scan id; a retry with the same id replays the stored result instead of recording again.
  - The order row is locked (`SELECT ... FOR UPDATE`), so simultaneous scans serialise and the second one is a `DUPLICATE`.
  - Scans share-lock the batch, so a close waits for in-flight scans.
  - Every scan is kept, including failures.

### 3.4 Dispatch
- Dispatch batch = one driver, a set of `AT_WAREHOUSE` orders (filter by area/merchant, bulk select).
- Orders become `OUT_FOR_DELIVERY` + `WITH_DRIVER` **only when the loading scan confirms them**, not when assigned.
- Unscanned assigned orders stay in warehouse and are flagged on the batch. Printable manifest (PDF).

**Implemented (Phase 4):**
- A dispatch run is a `DISPATCH` batch for one driver; one open run per driver (partial unique index). `orders.assignedBatchId` points at the open run an order is in, so an order is in at most one open run. Assignment needs `dispatch.manage` (Ops, Warehouse, Super Admin) and an `IN_WAREHOUSE` / `AT_WAREHOUSE` order.
- Moving an unloaded order to another driver's run needs a reason (audited); loaded orders cannot be reassigned or unassigned — they come back through a check-in.
- Loading scan results: `OK` (assigned here → `WITH_DRIVER`, `OUT_FOR_DELIVERY`, `driverId`, `dispatchedAt`), `WRONG_BATCH` (assigned to another driver), `INVALID_STATE` (not assigned / cancelled / not in the warehouse), `DUPLICATE`, `UNKNOWN`, `AMBIGUOUS`.
- Closing a run: unloaded orders are marked "not loaded" and released (note required); nothing loaded → run `CANCELLED`.

### 3.5 Delivery (driver)
- Allowed driver actions: Delivered, Attempted (reason), Postponed (new date), Return requested (reason), Note, Call, Maps, WhatsApp.
- Delivered records: timestamp, driver, COD expected (read-only), COD collected, payment method, currency ❓.
- If collected ≠ expected, the driver must pick a reason; the order goes to `discrepancyStatus = PENDING_REVIEW`. The driver **cannot** edit the expected COD. Approved discrepancies create a merchant adjustment (if the merchant was over-advanced) or a driver shortage.
- Cancellation: driver submits "return requested"; Ops/merchant confirmation sets `CANCELLED` ❓ (configurable: auto-confirm for certain reasons).

**Implemented (Phase 4):**
- Driver actions are allowed only while the driver holds the package (`WITH_DRIVER`, holder = driver). Ops (`dispatch.manage` + `delivery.update`) may record on a driver's behalf, with a note. Each action is an append-only `delivery_attempts` row keyed by a client action id (retries replay).
- **Delivered:** cash received is required (pre-filled with the COD; the expected COD is never editable). A different amount needs a reason and sets `codDiscrepancy` for review — how a discrepancy is settled with the merchant is OPEN_QUESTIONS #9, so there is no financial effect yet. `codStatus` → `HELD_BY_DRIVER` (or `NOT_APPLICABLE` when nothing was collected). Payment is recorded in the order's currency only (no FX, OPEN_QUESTIONS #4) and as cash (OPEN_QUESTIONS #8).
- **Not delivered:** reason required → `ATTEMPTED`, `attemptCount + 1`. **Postponed:** new date (not in the past) + reason → `POSTPONED`.
- **Cancellation (OPEN_QUESTIONS #11 default):** the driver requests; Ops (`orders.cancel`) confirms or declines. Ops may also cancel directly. Cancellable: `IN_WAREHOUSE`, `OUT_FOR_DELIVERY`, `ATTEMPTED`, `POSTPONED` (never-collected orders are voided instead; delivered orders cannot be cancelled). Effects: `CANCELLED`, `codStatus` → `NOT_APPLICABLE`, return stage `RETURN_PENDING` (or `RECEIVED_AT_WAREHOUSE` if already in the warehouse, and removed from any open run). Merchant finance: `ELIGIBLE` → `NOT_ELIGIBLE`; already advanced → `ADJUSTMENT_PENDING`, **a flag only — nothing is reversed or posted**. An order in a draft advance simply leaves the draft (a draft is only a calculation).
- Orders with 3+ failed attempts are listed for an Ops decision.

### 3.6 Returns
- Cancelled orders held by drivers must be scanned into a `RETURN_RECEIPT` batch at the warehouse.
- Return to merchant happens via a `MERCHANT_RETURN` batch (often combined with a new pickup at the same merchant — two batches, same trip).
- Missing return detection: cancelled orders with custody `WITH_DRIVER` older than N hours appear in the attention list and block the driver's settlement from being marked "clean".

**Implemented (Phase 4):**
- **Driver check-in** (`RETURN_RECEIPT`, one open per driver): expected = everything the driver holds that is not delivered. Cancelled → return stage `RECEIVED_AT_WAREHOUSE`; failed / postponed / still out for delivery → `IN_WAREHOUSE` (ready for a new run). Another driver's package is accepted as "not on list" (it is physically here). Delivered packages are refused.
- Closing: packages not brought back become `MISSING` with the driver as last holder (note required), unless an Ops user approves that the driver keeps undelivered **non-cancelled** packages (OPEN_QUESTIONS #10 default: scan back every evening unless Ops approves).
- **Merchant handover** (`MERCHANT_RETURN`, one open per merchant; `returns.handover`: Ops, Warehouse, Super Admin, and Pickup for handovers assigned to them): expected = the merchant's cancelled packages in the warehouse (staged as `READY_FOR_MERCHANT`). Scans → custody `RETURNED_TO_MERCHANT`, return stage `RETURNED_TO_MERCHANT`, `returnedAt`. Other merchants' packages (`WRONG_MERCHANT`) and non-cancelled packages are refused.
- `CLOSED` (return finance resolved) is set in Phase 5 once the return-fee policy is decided.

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
