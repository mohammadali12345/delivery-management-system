# Premium refinement and functionality audit (Midnight Logistics preview)

Branch `redesign/premium`. Checkpoint before this work: tag `checkpoint/pre-premium-refine`.
Before/after screenshots: `docs/design/screenshots/premium/` (1280 px, Midnight).

## 1. Visual changes (preview only; the current design is unchanged)

- **Type**: IBM Plex Sans + IBM Plex Sans Arabic (mixed Arabic/English names render in one family,
  bidi order correct) + IBM Plex Mono for codes with a slashed zero. Minimum size 12 px. No
  uppercase/tracked labels: table headers, sort buttons and eyebrows are sentence case 12/500.
  Figures, money and table cells use tabular numbers.
- **Money**: one spelling everywhere in the preview, currency code first (`USD 9,339.03`,
  `LBP 2,900,000`), USD in blue ink and LBP in teal ink (≥ 4.9:1 in both themes). The current
  design keeps its own spelling (`$9,339.03`) — both come from the same component.
- **Contextual light**: cards and route stations glow in the colour of what they count —
  Delivered green, Out for delivery cyan, Failed/Missing red, Pending amber, finance blue (USD)
  and teal (LBP). Pointer-following light, edge light and 1 px lift; off under reduced motion.
- **Dashboard**: cash position split into a USD card and an LBP card (outstanding driver cash,
  eligible for advance, owed to merchants, advances), same real figures as before.
- **Tables**: sentence-case header band, roomier rows, smooth row light with a cyan leading edge
  on clickable rows, clear selected state, current page highlighted, codes never wrap, compact
  filter selects.
- **Controls**: badges with a hairline in their own colour; cyan focus ring with soft halo on all
  fields (invalid stays red); tactile press on every button; danger buttons lit red; toasts carry
  their state colour; stray scrollbar on tab strips removed.

## 2. Functionality matrix

Legend — **A**: automated test (tests/, isolated `delivery_test` database); **B**: exercised in
the browser this session (read-only, as Super Admin); **S**: route × role check
(`npm run smoke`); **C**: present in code only, not exercised; **M**: missing.

| Area | Feature | Status | Evidence |
|---|---|---|---|
| Orders | Create / edit (state-dependent) | Implemented | A orders, order-management; B forms render |
| Orders | Tracking code + barcode, uniqueness | Implemented | A orders, scanning |
| Orders | Invoice reference | Partial (reference field only) | A (indirect) |
| Orders | Invoice printing; barcode/label printing; graphic barcode | **M** (labels deferred, OPEN_QUESTIONS #12) | — |
| Orders | Excel/CSV import | Implemented | A order-management; B import page + template download (CSV, 200) |
| Orders | Export | CSV only, selected rows | B `/orders/export` (CSV, 200); A csv writer |
| Orders | Bulk actions (export, void) | Implemented | A order-management |
| Orders | Search, filters, sort, pagination | Implemented | B search, area filter, sort asc, page 2 |
| Orders | Cancel, postpone, returns | Implemented | A delivery, e2e-100-orders |
| Orders | Duplicate / invalid barcode | Partial (48 h soft warning not found) | A orders, scanning |
| Pickup/Warehouse | Pickup batches, scanning + manual entry | Implemented | A scanning; B lookup scan (no record) |
| Pickup/Warehouse | Receiving, custody history | Implemented | A scanning |
| Pickup/Warehouse | Missing / found / lost | Implemented (compensation deferred #20) | A missing |
| Pickup/Warehouse | Duplicate-scan prevention | Implemented | A scanning, delivery |
| Pickup/Warehouse | Inventory | Partial (no stock-take) | A reports |
| Pickup/Warehouse | Receipt printing | **M** | — |
| Pickup/Warehouse | Manifest printing | Implemented | B manifest page renders with codes; print itself not verified |
| Dispatch/Drivers | Assignment, runs, loading scan | Implemented | A delivery |
| Dispatch/Drivers | Driver limited to own orders (server) | Implemented | A orders, delivery; S |
| Dispatch/Drivers | Delivered/failed/postponed/cancel/return, undo | Implemented | A delivery, e2e |
| Dispatch/Drivers | Driver cash view | Implemented | C (indirect A) |
| Dispatch/Drivers | Driver login | Implemented | S only (no login test) |
| Accounting | USD/LBP never mixed | Implemented | A domain, ledger, finance |
| Accounting | Settlements, advances, adjustments | Implemented, **posting gated off** | A finance, balances (server refuses posting) |
| Accounting | Driver shortages | Partial (write-off #7) | A finance |
| Accounting | Fees | Implemented | A domain, orders |
| Accounting | Statements, transactions, reconciliation | Implemented (CSV only; no PDF/Excel) | A finance, portal |
| Accounting | Financial reports / export | Implemented (CSV) | A reports; B `/reports/export` (CSV, 200) |
| Accounting | Exchange rate | **M** (#4) | — |
| Admin | Users (create, deactivate) | Partial (no edit / password reset) | A orders |
| Admin | Permissions | Read-only (defined in code) | S |
| Admin | Fee rules, company settings | Implemented | A (addFeeRule); C (saveCompany) |
| Portal | Login, own orders, tracking, statements, returns | Implemented, read-only | A portal; S |
| Portal | Merchant actions (create, cancel, profile) | Deferred (#14) | — |
| Customer | Public tracking page | **M** (not documented as required) | — |

Hardware/manual only: USB/Bluetooth barcode scanners, browser printing of manifests/reports,
driver app on real phones (call/WhatsApp/Maps hand-offs, offline scans), real merchant Excel files.

## 3. Roles

| Role | Lands on | Can do | Money | Server enforcement |
|---|---|---|---|---|
| Super Admin | /dashboard | Everything staff-side; only role to approve adjustments, manage fees and company settings | Full | `authorize()` in services |
| Ops Manager | /dashboard | Orders, merchants, pickup, warehouse, dispatch, returns, missing, users | Read | `authorize()`, `assertMayRecord` |
| Accountant | /dashboard | Advances, settlements, reports, view orders/merchants/drivers | Full (posting off) | `authorize("accounting.*")` |
| Data Entry | /dashboard | View/create/edit orders, validate, view merchants | **See finding** | `authorize("orders.*")` |
| Pickup | /dashboard | Own pickup batches, scanning, return handover | None | `orderScope`, batch ownership |
| Warehouse | /dashboard | Warehouse scanning, dispatch, returns, drivers | None | `authorize(...)` |
| Driver | /driver | Own assigned orders, outcomes, own cash | Own cash | `orderScope(driverId)`, custody holder |
| Merchant | /portal | Own orders, statements, returns (read-only) | Own | `orderScope(merchantId)` |

Route × role: 96 routes × 8 roles = 720 checks, 0 mismatches (current screens and preview twins).

**Fixed (checkpoint `checkpoint/pre-finance-permission-fix`):** merchant money is finance-only.
- `merchantFinancials(actor, id)` now refuses any role without `accounting.view` (server-side).
- `MerchantStatement` checks `authorizeMerchantFinance` (finance roles, or the merchant itself)
  before reading the ledger; the portal passes the merchant actor.
- The merchant page loads finance data only on the finance tab, hides the tab from other roles and
  sends a direct `?tab=finance` request to `/unauthorized`. Contact, orders and status counts stay
  visible to Data Entry for order entry.
- The preview dashboard no longer sends per-driver cash to roles without `accounting.view`
  (same rule as the current dashboard).
- Regression tests: `tests/integration/finance-access.test.ts` (8 roles, own/other merchant,
  anonymous); `npm run smoke` now also checks `/merchants/[id]?tab=finance` and its preview twin.

## 4. Remaining permission / security gaps (reported, not changed)

1. ~~**Warehouse sees driver cash held.**~~ **Fixed** (checkpoint `checkpoint/pre-driver-cash-fix`):
   `listDrivers(actor)` only queries and returns driver cash for `accounting.view`
   (`codHeld: null` otherwise); `/drivers` drops the "COD held" column and `/drivers/[id]` the
   "COD held" card for other roles. Load, deliveries and success rate stay visible. Tests in
   `tests/integration/finance-access.test.ts`.
2. **Finance read queries take no actor** (`listAdvances`, `getAdvance`, `listSettlements`,
   `getSettlement`, `listAdjustments`, `adjustmentCandidates`, `offsettableAdjustments`,
   `merchantBalances`, `driverBalances`, `financeChecks`). Today every caller is a page behind
   `accounting.view`, so nothing leaks; a future caller could. Defence in depth, not an exposure.
3. **`ledger.post` is defined but never checked.** Posting is gated by `FINANCE_POSTING_ENABLED`
   and the accounting permissions instead.
4. **No automated test for login, sessions, rate limiting or logout.**

## 5. Business workflow pass (Skip Scan, permissions, driver cash)

- **Skip Scan (demo only).** Every recorded-scan batch shows "Skip scan" per package and for all
  remaining. It sends the tracking code through the normal scan action (same permissions,
  validations and transitions), tagged `device = simulated-scan`. Shown and accepted only when
  `NODE_ENV` is not `production`; `SCAN_SIMULATION=off` hides it locally.
- **Editable role permissions.** Settings → Roles & permissions: a Super Admin edits Ops Manager,
  Data Entry, Pickup, Warehouse and Accountant. Stored in `role_permission_sets` (migration
  `20261127160000_role_permissions`, additive), applied on the server at every request, audited
  (`permissions.update` / `permissions.reset`). Super Admin, Driver and Merchant are fixed; order
  scope and app access (`orders.view.*`, `portal.access`, `driver_app.access`) follow the role.
  Nobody else can change permissions, and a Super Admin cannot edit their own role.
  Tests: `tests/integration/role-permissions.test.ts`.
- **Driver cash.** The driver app shows *COD to collect* (packages in hand, expected) separately
  from *Cash you are holding* (amounts actually recorded on delivery, not yet settled).
- **Complete process.** `tests/integration/business-scenario.test.ts` runs merchant setup → orders →
  pickup → warehouse → dispatch → driver → delivery (full, short, LBP, failed, refused) → returns →
  settlement drafts → merchant accounting → dashboard and reports, with simulated scans.

### Needs a business decision (not changed)

1. **Financial posting** is off. Settlements and advances can be prepared; confirming the cash a
   driver hands over (which clears cash held and records shortages) and approving/paying advances
   are refused. The scenario test shows, in its own process only, that confirming USD 70 of 75
   clears USD cash held, leaves LBP untouched, keeps the USD 5 shortage on the driver and refuses a
   second confirmation.
2. **Advance basis.** Merchants are advanced on warehouse-verified orders before delivery and at
   the registered COD: an undelivered order and a short-paid order (30 registered, 25 collected)
   are both included at full COD. Shortage write-off and recovery are OPEN_QUESTIONS #7.
3. **Exchange rate** between USD and LBP is not implemented (#4); the currencies are never mixed.
