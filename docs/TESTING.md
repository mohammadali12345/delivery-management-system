# Testing

## How to run

```bash
npm run test
npm run check
```

`npm run test` runs the unit and integration tests. `npm run check` runs typecheck, lint and tests together.

- Integration tests use a **separate database**, `delivery_test`, on the local embedded PostgreSQL. They never touch the development data.
- `tests/global-setup.ts` checks that the test URL is local and contains `_test`, drops and recreates the schema, and applies all migrations.
- If the embedded server is not already running, the tests start it and stop it afterwards.
- Test files run sequentially because they share one database.

## Suites

| File | Kind | What it proves |
|---|---|---|
| `tests/unit/domain.test.ts` | Unit (no I/O) | Decimal money with no floating-point drift; USD/LBP can never be mixed; strict amount parsing per currency; Lebanese phone normalisation without mangling foreign numbers; fee-rule priority and effective dates; lifecycle / custody / finance state machines; permission matrix (drivers and merchants can't touch money; only the Super Admin and Accountant can post to the ledger) |
| `tests/integration/ledger.test.ts` | Integration (real PostgreSQL) | Balanced posting; derived balances; app-level rejection of unbalanced, cross-currency, single-line, zero and sub-cent journals; idempotent replays; key-reuse conflicts; **8 concurrent duplicate posts produce exactly one journal**; database refuses UPDATE/DELETE on posted entries; database rejects unbalanced journals and currency mismatches **even when the service is bypassed**; reversals (once only, never of a reversal, reason required) |
| `tests/unit/csv.test.ts` | Unit | CSV reader: quoted fields, escaped quotes, CRLF, BOM, `;` and tab delimiters; CSV writer round-trips and neutralises spreadsheet formulas (`=cmd()` → `'=cmd()`) |
| `tests/integration/scanning.test.ts` | Integration | Pickup → warehouse workflow **scenarios A–G** (table below); one open pickup per merchant, including two racing creations; unknown and wrong-merchant codes logged without moving anything; database refuses custody changes that bypass the custody service, forbidden transitions and deletion of custody history |
| `tests/integration/order-management.test.ts` | Integration | Editing before pickup (optimistic lock, audit, timeline); after pickup, identity fields locked and amount changes need ops permission + reason; void only before collection (removed from open pickup lists); validate / reject; CSV import preview with row-level errors (invalid phone, duplicates in file, already registered, unknown area), import committed **once** per idempotency key, merchants resolved per row and never mixed; real `.xlsx` file parsed; import refused without `orders.create` |
| `tests/integration/delivery.test.ts` | Integration | Phase 4: assignment moves nothing; only assigned packages load (`WRONG_BATCH`, not assigned, unknown, duplicate); unloaded packages released at close; reassignment needs a reason and is audited; loaded packages cannot be unassigned; **6 concurrent loading scans → one custody move**; **two concurrent assignments of one package → one run**; role restrictions; delivered with full / different COD (reason required, discrepancy flagged, expected COD unchanged, no ledger lines); retried driver action replays; failed → postponed → delivered; only the holding driver acts, Ops on behalf with a note; cancel request → Ops confirm → check-in → merchant handover (wrong merchant and non-cancelled refused); missing return attributed to the driver; Ops-approved overnight keep (never for cancelled); request declined; warehouse cancellation removes the package from its run; cancelling an advanced order only flags `ADJUSTMENT_PENDING` (no journal); delivered / uncollected orders cannot be cancelled; custody integrity after the full chain |
| `tests/integration/finance.test.ts` | Integration | Phase 5: with posting off, drafts and settlement preparation work but approve / pay / confirm / approve-adjustment are refused and **no journal exists**; finance restricted to accounting roles; exact decimals (3 × $10.10 − 3 × $3.33 = $20.31), USD and LBP never combined, one draft per merchant + currency, removal / discard / cancellation leave the draft; **racing drafts never share an order**. Illustrative policy (posting switched on for the test only): worked examples 5.1 (100 orders, $6,500 owed, paid $4,000 + $2,500, overpayment refused, payment retry replays, ledger balanced, records immutable), 5.2 (cancellation after advance → adjustment approved by a different person → offset $100 → net $800 → balance 0, statement closes at 0) and 5.3 (expected $400, received $350 with a note, $50 carried on the driver, deliveries settled once); **3 racing payments → only one**; **2 racing approvals → one journal** |
| `tests/integration/portal.test.ts` | Integration | Phase 6: a merchant never gets another merchant's order, advance or adjustment from the portal queries; drafts and unapproved adjustments are hidden; staff accounts are refused; the merchant tracking view hides staff names, internal events and free-text notes |
| `tests/unit/whatsapp.test.ts` | Unit | wa.me links for Lebanese numbers in several formats, foreign numbers kept, invalid numbers refused, prepared messages URL-encoded |
| `tests/integration/reports.test.ts` | Integration | Phase 7: runs every report on records produced by the real workflow (pickup, receipt with one missing, dispatch, 2 deliveries incl. a COD difference, a failed attempt, a cancellation): delivery totals per Beirut day, driver loaded / delivered / failed / cancelled / cash / differences, inventory, missing, returns, settlements, empty statement while nothing is posted |
| `tests/integration/e2e-100-orders.test.ts` | Integration | Phase 8: the full 100-order workflow above |
| `tests/integration/orders.test.ts` | Integration | Order registration (tracking codes, E.164 phones, fee snapshot, timeline event); changing the default fee never alters existing orders; per-merchant barcode uniqueness; validation messages; fee override needs financial permission; merchants, drivers and accountants cannot register orders; order history is append-only; **merchant data isolation** (scenario 13); driver and pickup scoping; Argon2 hashing; user-admin rules |

### Workflow scenarios A–G (`tests/integration/scanning.test.ts`)

| Scenario | What the test does | Result |
|---|---|---|
| A | 100 registered orders, pickup scans 98, closes with a note | 98 `WITH_PICKUP_AGENT` (held by the pickup employee), 2 stay `REGISTERED` / `AT_MERCHANT` and are marked "not scanned"; closing without a note is refused; scans after close are refused; the next pickup expects exactly the 2; merchant finance stays `NOT_ELIGIBLE` |
| B | Warehouse receives 97 of the 98 | 97 `AT_WAREHOUSE` / `IN_WAREHOUSE` / `ELIGIBLE`; the 98th becomes `MISSING` (last holder kept); a never-collected package is rejected; the same pickup cannot be received twice; found later through an exceptions receipt; no journal entries anywhere |
| C | Same barcode scanned twice, and a retried request | Second scan = `DUPLICATE`, still exactly one pickup custody movement; a retry with the same scan id replays the original result; reusing a scan id for another code is refused |
| D | 10 simultaneous scans of one package (two employees); 4 simultaneous receipt scans in two receipts | Exactly one accepted, the rest `DUPLICATE` / refused; exactly one custody event |
| E | Merchants A and B use the same barcodes | Pickup resolves only within the batch's merchant; each receipt resolves to the order it expects; a receipt expecting neither returns `AMBIGUOUS` and moves nothing; the tracking code resolves it |
| F | Pickup, data-entry and driver users attempt warehouse scans; a pickup employee scans into a colleague's batch | `ForbiddenError` from the backend; no scan event, no custody change |
| G | Mixed workflow then integrity check | Latest custody event equals current custody and holder for every order; every status is compatible with its custody; every custody movement has a timeline entry |

## Latest results (2026-11-18, final completion pass)

| Check | Result |
|---|---|
| `npm run test` | **113 / 113 passed** (14 files: 3 unit, 11 integration) |
| `npm run typecheck` / `npm run lint` | Pass, no errors or warnings |
| `npm run build` (production) | Pass |
| `npm run smoke` | 50 routes × 8 roles = **376 checks, 0 mismatches**, no server errors |
| Migrations | All 7 applied to an empty database (test setup); `prisma migrate diff` vs `schema.prisma`: no difference |

New tests: `missing.test.ts` (found / lost, permissions, draft-advance detachment, found returns, two supervisors at once), `balances.test.ts` (posting lock, roles, limits, replay, racing payments, merchant-safe memo, payout excludes unpaid advances), delivery correction (in `delivery.test.ts`), dashboard figures vs direct database counts (in `reports.test.ts`), and the extended 100-order end-to-end test (concurrent duplicate scans, unknown code, role refusals, duplicate payment replayed, overpayment refused, delivery undone and re-recorded, balances paid off to zero).

Not verified in the browser this pass: the new buttons (Mark found / Declare lost / Undo delivery / balance payments) were not clicked through in the browser, because signing in needs the development password, which I did not use. They are covered by service-level tests, and the pages render for every role in the smoke test.

## Results (2026-11-17, Phases 4–8)

| Check | Result |
|---|---|
| `npm run test` | **101 / 101 passed** (12 files: 3 unit, 9 integration) |
| `npm run typecheck` / `npm run lint` | Pass, no errors or warnings |
| `npm run build` (production, Next.js 16.4.6) | Pass |
| `npm run smoke` | 50 routes × 8 roles = **376 checks, 0 mismatches**, no server errors (3 routes skipped: no sample record in the dev data) |
| Migrations on an empty database | All 6 applied with `prisma migrate deploy`; `prisma migrate diff` vs `schema.prisma`: no difference |
| `npm audit` | 0 vulnerabilities |
| Dev data integrity | 644 orders: 0 without custody history, 0 mismatches; 0 journals (nothing posted) |
| Browser checks | Dispatch (assign / unassign / loading / close / manifest), driver app at 375 px (delivered with a different amount, cash), returns queues, accounting (draft prepared and discarded, approve locked), merchant portal at 375 px (curated tracking, statements, returns), 12 staff pages with 0 px horizontal overflow at 375 px, CSV export |

### End-to-end scenario (`tests/integration/e2e-100-orders.test.ts`)

One merchant, 100 orders, every step of the real services in one test (financial steps under the **illustrative** proposed policy): registration (fee from the $5 rule) → pickup 100 → warehouse 97 + 3 missing → advance $6,305 approved and paid → 2 drivers, loading scans → 85 delivered (2 paid less), 6 failed, 2 postponed, 4 refused and cancelled (flagged, nothing reversed) → check-ins (12 back) → merchant handover (4) → settlements $3,140 exact and $2,775 of $2,795 → 6 adjustments approved by a second person (merchant owes $275) → 3 missing packages found → second advance $195 fully offset (net $0, offsets may not go below zero) → **final: merchant owes $80, driver 2 owes $20, cash box −$390, fee revenue $500, ledger balanced, all reconciliation checks pass, custody intact, delivery report totals match**.

## Results (2026-11-17, Phase 4)

| Check | Result |
|---|---|
| `npm run test` | **82 / 82 passed** (7 files) |
| `npm run typecheck` / `npm run lint` | Pass, no errors or warnings |
| `npm run smoke` (route × role) | 45 routes × 8 roles = 344 checks, 0 mismatches, no server errors (2 routes skipped: no return check-in / handover record in the dev data yet) |
| Migrations | 5 migrations applied to the dev database; the test setup applies all of them to an empty schema on every run |
| Browser checks | Pass: dispatch assign / unassign (with reason), loading scans (not assigned → refused, loaded, duplicate), review & close with 1 not loaded, manifest, driver app at 375 px (delivered with a different amount + reason, cash page, no horizontal overflow), returns queues |

`npm run smoke` is the role smoke test, now a script in the repository (`scripts/smoke-routes.ts`). It reads the permission each page requires from the source, signs in one seed user per role with a short-lived session, and compares the outcome with the permission matrix. It needs the running dev server and refuses non-local databases.

## Results (2026-10-28, Phase 2 + 3)

| Check | Result |
|---|---|
| `npm run test` | **66 / 66 passed** (6 files) |
| `npm run typecheck` | Pass, no errors |
| `npm run lint` | Pass, no errors or warnings |
| `npm run build` (production) | Pass, 46 routes |
| Migrations on a clean database | Pass (the test setup drops the schema and applies all migrations on every run) |
| `prisma migrate status` (dev database) | 3 migrations, schema up to date |
| Route/role smoke test | Pass: 46 routes × 8 roles. No 5xx and no error pages. The new routes (import, edit, export, receipts, inventory views) are checked automatically against the permission matrix: 0 mismatches |
| Dev data integrity | 641 seeded orders: 0 without custody history, 0 where the latest custody event disagrees with the order |
| Browser checks (built-in browser) | Pass. Details below |

Phase 2 + 3 browser walkthrough (signed in as the operations manager):
- created 3 orders with the quick-add form (Ctrl+Enter, merchant and area remembered);
- opened pickup batch PK-20261028-008 from the dialog (3 expected) and sent five scans back-to-back: collected, duplicate, unknown code, another merchant's barcode (wrong merchant), collected by lower-case tracking code. All were recorded in order;
- Review & close required a note for the package left behind; the batch closed with 2 collected and 1 not scanned;
- opened receipt WR-20261028-001 for two pickup batches (3 expected), received 2, the never-collected package was rejected, closed with a note; the unscanned package appeared under **Missing** with its last holder;
- inventory tabs, receiving history and the order page (custody panel, custody history, scan history, handovers, timeline, audit history);
- no horizontal overflow at 375 px and 768 px on the pickup, receipt, inventory, import, order detail and order edit pages. Three overflows were found and fixed.

Two bugs were found in the browser and fixed:
1. The close dialog showed the counts from page load, not the live scan state.
2. Detail-page grids could grow wider than a phone screen.

Phase 1 browser checks covered:
- login, wrong-password error and logout;
- the dashboard loading seeded data;
- quick-add order creation, including the Ctrl+Enter shortcut, remembered merchant and area, and the live duplicate-barcode warning;
- order search and order detail;
- the scan station (known and unknown barcodes);
- mobile layout at 375 px (no horizontal overflow, card tables, drawer navigation);
- driver app sign-in.

The role smoke test (`npm run smoke`) is not part of `npm run test` because it needs the running dev server.

## Not yet covered

- Playwright browser E2E suite. The browser checks were run manually through the built-in browser (layout verified by measurement); the full workflow is covered at service level by the end-to-end test.
- Physical USB/Bluetooth scanners. Scanners in keyboard mode type the code and Enter, which is exactly what the walkthrough simulated, but no real hardware was used.
- Excel files from real merchants (only a generated `.xlsx` is tested).
- Financial workflows under **confirmed** policies: the tests use the proposed defaults (labelled illustrative). Re-run them once OPEN_QUESTIONS #1–#8 are answered.
- A real `pg_dump` / `pg_restore` drill (needs a server PostgreSQL).
