# Financial Accounting Specification

> Status: **Phase 5 infrastructure implemented; posting money is switched off.** The return-fee policy (§6) and the other money rules are **not final** until [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md) #1–#8 are answered.
>
> **What works today:**
> - Advance **drafts** (calculation only, nothing owed): one per merchant and currency, built from `ELIGIBLE` orders, with per-order COD and fee snapshots. Orders can be removed, the draft discarded, and a cancelled order automatically leaves its draft.
> - **Settlement preparation**: per driver and currency, expected cash = the amounts the driver recorded as collected; the accountant can enter the counted cash and see the difference as a preview.
> - **Adjustment requests** (records only), the queue of orders that may need one (cancelled after an advance, COD differences), merchant **statements** from the ledger, and the automated reconciliation checks of §9.
>
> **Built, tested, but refused while `FINANCE_POSTING_ENABLED` is not `true`:** approving an advance (with offsets), recording advance payments, confirming a settlement, approving an adjustment. The integration tests exercise them with the *proposed* defaults, explicitly labelled as illustrative. The proposed defaults are in `src/domain/finance-policy.ts`.
>
> **Implementation notes:**
> - Approval posts **per order** (Dr COD clearing c · Cr merchant c − f · Cr fee revenue f), key `advance:{id}:approve`. Offsets are allocation rows, not extra lines. Offsets may bring the net to zero, never below (proposed #6).
> - Payments: Dr merchant · Cr cash box (CASH) or a wallet account per method, key `payment:{clientPaymentId}`. Overpayment refused, including under concurrent requests (tested).
> - Settlement confirmation posts two journals: the driver's COD collections per order (Dr driver · Cr COD clearing, key `settlement:{id}:cod`) and the cash received (Dr cash box · Cr driver, key `settlement:{id}:receipt`). A shortage stays on the driver's account (proposed #7). Delivery itself does not post; the collection is recognised at settlement, which nets to the same balances.
> - Adjustments: positive = the merchant owes; approval by a different person with `accounting.adjustments.approve` (Super Admin today); posts Dr merchant / Cr counter-account (COD clearing, fee revenue, return-fee revenue or write-off).
> - Database guards: an order is in at most one active advance and one active settlement; one draft per merchant + currency; one open settlement per driver + currency; amount CHECKs (net = gross − fees − offsets, paid ≤ net); payments and allocations append-only; items of an approved advance or a confirmed settlement are frozen.

## 1. Principles

1. **The ledger is the single source of truth.** Balances are computed from ledger lines, never stored as a mutable field and never derived from current order statuses.
2. **Double-entry.** Every journal's lines sum to zero *per currency*. This makes "money appeared from nowhere" bugs structurally impossible and gives a built-in reconciliation check.
3. **Append-only.** Journal tables reject `UPDATE`/`DELETE` (Postgres trigger). Mistakes are fixed with a *reversal journal* that references the original.
4. **Idempotent.** Each journal has a unique `idempotencyKey` derived from its business event (`advance:{id}:approve`, `payment:{clientPaymentId}`, `settlement:{id}:confirm`, `adjustment:{id}:approve`). Replaying a request cannot post twice (scenario 17).
5. **Currency-pure.** Every account is single-currency. USD and LBP are never added. Conversions use an explicit FX journal that stores the rate used.
6. **Decimal only.** `NUMERIC(18,2)` in Postgres, `decimal.js` in code; rounding is explicit (half-up, 2 dp for USD, 0 dp for LBP).

## 2. Chart of accounts

Each row exists once per currency (USD, LBP).

| Account | Type | Owner | Meaning of balance |
|---|---|---|---|
| `MERCHANT:{merchantId}` | Liability | merchant | **Credit** = company owes merchant · **Debit** = merchant owes company |
| `DRIVER:{driverId}` | Asset | driver | Debit = cash the driver holds/owes the company |
| `CASHBOX:{name}` | Asset | company | Physical cash at accounting (can have several, e.g. Main safe) |
| `BANK/WALLET:{name}` | Asset | company | Whish / OMT / bank, if used ❓ |
| `COD_CLEARING` | Asset | company | COD the company expects to collect from recipients for advanced orders |
| `REVENUE:DELIVERY_FEE` | Revenue | company | Delivery fees earned |
| `REVENUE:RETURN_FEE` | Revenue | company | Return/cancellation fees, if policy charges them |
| `FX:CONVERSION` | Equity/clearing | company | Holds the two legs of a currency conversion |
| `EXPENSE:WRITE_OFF` | Expense | company | Approved shortage/loss write-offs |

UI shows merchant balances in plain language: **"We owe merchant $X"** or **"Merchant owes us $X"**.

## 3. Journals by business event

Sign convention below: `Dr` = debit (+), `Cr` = credit (−).

| Event | Journal |
|---|---|
| **Advance approved** (per order: COD c, fee f) | Dr `COD_CLEARING` c · Cr `MERCHANT` (c − f) · Cr `REVENUE:DELIVERY_FEE` f |
| **Advance payment** p | Dr `MERCHANT` p · Cr `CASHBOX`/`WALLET` p |
| **Delivered, cash collected** k | Dr `DRIVER` k · Cr `COD_CLEARING` k |
| **Driver settlement** (received r) | Dr `CASHBOX` r · Cr `DRIVER` r — any shortage simply remains as a debit on `DRIVER` |
| **Shortage write-off** (approved) w | Dr `EXPENSE:WRITE_OFF` w · Cr `DRIVER` w |
| **Cancelled after advance** (fee waived policy) | Dr `MERCHANT` (c − f) · Dr `REVENUE:DELIVERY_FEE` f · Cr `COD_CLEARING` c |
| **Cancelled after advance** (fee retained policy) | Dr `MERCHANT` c · Cr `COD_CLEARING` c |
| **Return fee** R (if charged) | Dr `MERCHANT` R · Cr `REVENUE:RETURN_FEE` R |
| **Approved COD discrepancy** (customer paid d less, merchant agreed) | Dr `MERCHANT` d · Cr `COD_CLEARING` d |
| **Manual adjustment** (approved, with reason) | Dr/Cr `MERCHANT` vs. appropriate account |
| **FX: USD order paid in LBP** (rate x) | Dr `DRIVER/LBP` (c·x) · Cr `FX/LBP` (c·x) · Dr `FX/USD` c · Cr `COD_CLEARING/USD` c — rate stored on the journal |
| **Any correction** | Reversal journal (all lines negated) + new correct journal; both reference the original |

Why the advance posts at **approval** (not at warehouse receipt): approval is the accountant's control point. Before approval an order is merely *eligible*; nothing is owed in the books until an authorized person confirms the batch. If an order happens to be delivered before its advance is approved, `COD_CLEARING` is temporarily credit-side for that order; it nets to zero once the advance is approved. This is expected and reported.

## 4. Merchant advance lifecycle

```mermaid
stateDiagram-v2
  [*] --> DRAFT: calculate
  DRAFT --> DRAFT: add/remove orders, choose offsets
  DRAFT --> APPROVED: approve (posts journal)
  DRAFT --> VOIDED: discard (nothing posted)
  APPROVED --> PARTIALLY_PAID: payment < net
  APPROVED --> PAID: payment = net
  PARTIALLY_PAID --> PAID
  APPROVED --> VOIDED: void (reversal journal, only if no payments)
```

**Calculation** (one advance = one merchant + one currency):

1. **Eligible orders** = `merchantFinStatus = ELIGIBLE` (warehouse-received, not cancelled, not already in a non-voided advance). Enforced by a partial unique index: an order can be in at most one active advance.
2. **Gross COD** = Σ c · **Fees** = Σ f (snapshotted on each order).
3. **Offsets** = approved open merchant receivables the accountant selects (cancellation reversals, return fees, discrepancies, manual charges), each with remaining amount ≥ allocation.
4. **Net payable** = Gross − Fees − Offsets. If negative, the advance cannot be approved for payment; the remainder stays as "merchant owes us" ❓.
5. **Approve** → journal posted, items frozen, offsets recorded as `AdjustmentAllocation` rows (allocations explain *why* we pay less; they do not post extra ledger lines, because the receivable was already posted when the adjustment was approved — this avoids double counting).
6. **Pay** → one or more `AdvancePayment` rows (method, reference, payer, client idempotency key). Overpayment is blocked.

States are distinct and never inferred: *calculated* ≠ *approved* ≠ *partially paid* ≠ *paid*.

## 5. Worked examples

### 5.1 Basic advance (from the brief)
100 verified orders, COD $7,000, fee $5 each.

| Step | Journal | Merchant balance |
|---|---|---|
| Approve | Dr COD_CLEARING 7,000 · Cr MERCHANT 6,500 · Cr FEE_REV 500 | We owe $6,500 |
| Pay $4,000 (partial) | Dr MERCHANT 4,000 · Cr CASHBOX 4,000 | We owe $2,500 — advance `PARTIALLY_PAID` |
| Pay $2,500 | Dr MERCHANT 2,500 · Cr CASHBOX 2,500 | $0 — advance `PAID` |

### 5.2 Cancellation after advance, offset against next advance (from the brief)
A prepaid order (COD $105, fee $5, merchant received $100) is cancelled. Policy in this example: fee waived.

| Step | Journal | Merchant balance |
|---|---|---|
| Adjustment approved (ADJ-1, $100) | Dr MERCHANT 100 · Dr FEE_REV 5 · Cr COD_CLEARING 105 | Merchant owes $100 |
| New advance approved: COD $1,000, fees $100, offset ADJ-1 $100 | Dr COD_CLEARING 1,000 · Cr MERCHANT 900 · Cr FEE_REV 100 + allocation ADJ-1→ADV $100 | We owe $800 |
| Pay $800 | Dr MERCHANT 800 · Cr CASHBOX 800 | $0 |

Net payable = 1,000 − 100 − 100 = **$800** ✅. ADJ-1 becomes `FULLY_OFFSET`. Its link to the original order, the return scans, and the new advance are all visible on the statement.

### 5.3 Driver reconciliation (from the brief)
Driver delivered 95 orders, cash COD expected $6,900, hands over $6,850.

| Step | Journal | Driver balance |
|---|---|---|
| 95 deliveries | Dr DRIVER 6,900 · Cr COD_CLEARING 6,900 (one line per delivery) | Driver holds $6,900 |
| Settlement confirmed, $6,850 received | Dr CASHBOX 6,850 · Cr DRIVER 6,850 | **Shortage $50** carried on driver |
| (optional) write-off approved | Dr WRITE_OFF 50 · Cr DRIVER 50 | $0 |

## 6. Return / cancellation fee policy (configurable, ❓ awaiting decision)

Per-merchant setting, with a system default:

| Policy | Merchant owes back after a prepaid cancellation | Company earns |
|---|---|---|
| `FEE_WAIVED` | c − f (exactly what was advanced) | 0 |
| `FEE_RETAINED` | c (advance + the delivery fee as return charge) | f |
| `FIXED_RETURN_FEE` | c − f + R | R |
| `PERCENT_OF_FEE` | c − f + p·f | p·f |

For cancellations **before** advance approval, nothing is reversed; only a return fee (if the policy charges one) is posted as a receivable.

The policy in force is **snapshotted onto the adjustment** at the time it is created, so later policy changes don't rewrite history.

## 7. Adjustments

`FinancialAdjustment`: merchant, currency, type (`CANCELLATION_REVERSAL`, `RETURN_FEE`, `COD_DISCREPANCY`, `MANUAL_CHARGE`, `MANUAL_CREDIT`), amount, reason, linked order(s), status:

```
PENDING_APPROVAL → APPROVED (journal posted) → PARTIALLY_OFFSET → FULLY_OFFSET
PENDING_APPROVAL → REJECTED
APPROVED → SETTLED_DIRECTLY (merchant paid cash back instead of offset)
```
- System-generated adjustments (cancellation of a prepaid order) are created automatically in `PENDING_APPROVAL`.
- Manual adjustments require reason + an approver different from the requester (Super Admin or designated accountant).

## 7a. Balance payments (implemented, posting-gated)

| Event | Journal |
|---|---|
| Driver repays a carried shortage | Dr cash box / wallet · Cr driver |
| Merchant pays back what it owes | Dr cash box / wallet · Cr merchant |
| Company pays a merchant credit outside an advance | Dr merchant · Cr cash box / wallet |

A balance payment can only reduce an existing ledger balance. For a payout, the part of the merchant's credit that an approved, unpaid advance will pay is excluded (it is paid from the advance). Each payment has a client payment id used as the journal idempotency key, so a retry replays and racing requests cannot overshoot (the account row is locked while the balance is read).

## 8. Merchant statement

Generated from `MERCHANT:{id}` ledger lines for a date range, per currency:
opening balance → each line (date, type, reference, order/advance/adjustment link, debit, credit, running balance) → closing balance. Annex: orders included in each advance, open adjustments. Export PDF + Excel.

## 9. Reconciliation checks (automated, shown on the accounting dashboard)

- Σ all ledger lines per currency = 0 (global integrity).
- `COD_CLEARING` balance = Σ COD of advanced, undelivered, uncancelled orders (± pending timing items, listed).
- Each driver balance = Σ collected-unsettled COD + open shortages.
- Each advance: Σ payments ≤ net payable; status matches payments.
- Each adjustment: Σ allocations ≤ amount.

Any mismatch raises an "Attention required" item rather than being auto-corrected.
