# Development Progress & Roadmap

_Last updated: 2026-11-18 (final software completion pass)_

## Current status

| Phase | Status |
|---|---|
| 0 — Discovery & architecture | ✅ Done. Open business questions still pending (see [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)) |
| **1 — Foundation** | ✅ **Implemented and verified locally** (details below) |
| **2 — Orders & merchants** | ✅ **Implemented and verified** (edit with state rules, void, validate, CSV/XLSX import, export, bulk void) |
| **3 — Pickup & warehouse** | ✅ **Implemented and verified** (recorded scans, custody tracking, pickup batches, warehouse receipts, inventory, missing queue) |
| **4 — Dispatch, drivers & returns** | ✅ **Implemented and verified** (dispatch runs, loading scans, manifests, driver delivery actions, cancellations, return check-in, merchant handover) |
| **5 — Accounting** | 🟡 **Infrastructure implemented and tested; posting money switched off** until OPEN_QUESTIONS #1–#8 are confirmed (see below) |
| **6 — Merchant portal & WhatsApp** | ✅ **Implemented and verified** |
| **7 — Dashboards, reports & polish** | ✅ **Implemented and verified** (Arabic translation not done — waits for OPEN_QUESTIONS #15) |
| **8 — Testing & deployment preparation** | ✅ **Done locally** (end-to-end 100-order test, clean-database migration check, security review, deployment and training guides). **Not deployed** — needs your approval and a server |

## Final completion pass — what is done (2026-11-18)

- **Missing packages — supervisor resolution** (`missing.resolve`: Operations Manager, Super Admin). From the order page: **Mark found** (the package is in the warehouse now; it continues exactly as after a receipt / check-in scan) or **Declare lost** (final; order and custody become `LOST`, still attributed to the last holder). Reason required, custody event + timeline + audit log written. A loss never reverses money: an already-advanced order is flagged `ADJUSTMENT_PENDING`, a draft advance drops it. Warehouse inventory has a **Lost** tab; the missing report lists missing and lost packages. Merchants see "Declared lost — our team will contact you", never the staff reason.
- **Undo a delivery recorded by mistake** (`delivery.correct`: Operations Manager, Super Admin). Allowed only before the cash is in a settlement: the package goes back to the driver as out for delivery, the cash is no longer counted as collected, and the original delivery attempt stays in the history.
- **Balance payments** (posting-gated): a driver repays a carried shortage, a merchant pays back what they owe, or the company pays a merchant credit that is not part of an advance. A payment can only reduce an existing balance (never create one), is recorded once per payment id (double clicks and retries replay), and racing payments cannot overshoot. Buttons on **Driver settlements** (drivers who only carry a debt now appear too) and on the merchant's **Finance** tab. Internal notes stay in the audit log; merchants only see the payment on their statement.
- **Dashboard accuracy**: "In transit", "In warehouse" and "Out for delivery" now come from physical custody, so a missing package is counted once (as missing). A test compares every dashboard figure with direct database counts. Links on the dashboard only point to pages the viewer's role can open, and the money tiles are shown only to roles with accounting access.
- **End-to-end test extended**: concurrent duplicate scans, unknown barcodes, role refusals, a duplicated advance payment (replayed once), an overpayment (refused), a delivery undone and recorded again, and final balances paid off to zero.

## Phase 8 — what is done

- **End-to-end test** (`tests/integration/e2e-100-orders.test.ts`): one merchant, 100 orders registered through the real service → pickup (100) → warehouse (97, 3 missing) → advance → 2 drivers loaded → 85 delivered (2 with a COD difference), 6 failed, 2 postponed, 4 cancelled → check-ins → merchant handover → 2 settlements (one $20 short) → 6 adjustments approved by a different person → missing packages found → second advance with offsets → exact final balances (merchant owes $80, driver owes $20, $500 fee revenue), ledger balanced, reconciliation checks green, custody intact, reports agree. Financial steps use the **proposed** policies and are labelled illustrative.
- **Migrations on an empty database**: all 6 migrations applied with `prisma migrate deploy` to a brand-new database; `prisma migrate diff` against `schema.prisma` reports **no difference**.
- **Dependencies**: Next.js 16.4.3 → 16.4.6 (moderate advisory GHSA-mfr8-8qww-v76h); dev-tooling advisories fixed with `npm audit fix` (lockfile only). `npm audit` reports **0 vulnerabilities**.
- **Security review**: Argon2id, hashed DB sessions, login rate limit, role checks on every page and action (smoke test 50 routes × 8 roles = 376 checks, 0 mismatches), merchant isolation, append-only tables, security headers + HSTS in production, no secrets / `.env` / database files in Git history (scanned all commits).
- **Production bootstrap**: `npm run create-admin` creates the first Super Admin on an empty database (refuses if one exists); verified on a fresh database.
- **Guides**: [DEPLOYMENT.md](DEPLOYMENT.md) (requirements, environment, installation, updates, backups / restore, go-live checklist) and [TRAINING.md](TRAINING.md) (per role).
- **Not done (needs approval or a server)**: deployment; Node 22 on the server (Node is system software); a backup restore drill with `pg_dump` / `pg_restore` (not available in the embedded development PostgreSQL); Playwright browser E2E suite (the browser checks were run manually through the built-in browser); real scanner hardware.

## Phase 7 — what is done

- **Dashboard**: total orders, pending pickup, in warehouse, assigned-not-loaded, out for delivery, delivered today, not delivered today (failed / postponed / cancelled), pending returns, missing packages, delivery success; money row with eligible-for-advance, owed to merchants (ledger) and cash with drivers. Attention list adds driver cancellation requests, 3+ failed attempts and COD differences.
- **Reports** (`/reports`, `src/server/modules/reports/reports.ts`): orders by date and merchant, delivery performance per day, driver performance, warehouse inventory, missing packages, returns, merchant statement, driver settlements. Filters per report (period, merchant, driver, currency, status). **CSV export** of any report (all rows, formula-safe, UTF-8 BOM for Excel, audited as `report.export`); print / save as PDF from the browser. Financial reports need `accounting.view`.
- **Polish**: navigation no longer marks finished modules as previews; the remaining "preview" banners and the disabled label-print button were removed; pending business decisions are shown as "Decision pending · question #N"; loading and error screens for the driver app and portal; action buttons stay visible in the phone card layout; 12 staff pages and the portal / driver pages verified at 375 px with no horizontal overflow.
- **Branding**: the product name comes from `NEXT_PUBLIC_PRODUCT_NAME` (placeholder "Relay"); the company name on documents from Settings → Company. No final name or logo was invented.
- **Arabic / RTL**: the layout stays RTL-ready (logical spacing, mirrored icons, Arabic font loaded, CSV exports keep Arabic text). Translating the interface was not started: it waits for the scope decision in OPEN_QUESTIONS #15.

## Phase 6 — what is done

- **Merchant portal** (`/portal`): overview, my orders (search, status and date filters), order page, **returns** (on the way back / returned), **statements** (ledger statement per currency, approved advances with payments, approved adjustments). Mobile-friendly; verified at 375 px.
- **Server-side isolation**: portal data comes from `src/server/modules/portal/queries.ts`, scoped to the signed-in merchant and selecting only merchant-safe fields. Drafts, pending or rejected adjustments, staff names, custody holders and internal notes are never sent. Tested.
- **Merchant-safe tracking**: the order history shown to merchants is a curated, plain-language list (`src/domain/merchant-tracking.ts`). Reassignments, finance steps, cancellation requests and free-text notes are hidden; a driver's failed-attempt reason is shown only as the fixed phrase they picked.
- **WhatsApp click-to-chat** (no paid API): prepared messages via `wa.me` links, Lebanese numbers normalised (`03 123 456` → `9613123456`, foreign numbers kept). Order page: customer (confirm address / time, second phone), merchant update, driver. Driver page and merchant page (including "returns ready"). Driver app: "on my way" / "missed you" messages. Opening a chat is recorded in the audit log as `whatsapp.initiated`; nothing is ever marked as sent.
- Merchant portal accounts are created by staff from Employees (role Merchant, linked to the merchant).

## Phase 5 — what is done (posting switched off)

- **Advances** (`/accounting/advances`): eligible orders per merchant and currency; **Prepare draft** (calculation only); draft page with totals, order list, remove orders, discard. Approve (with offsets of approved adjustments) and Record payment are built and tested but **locked** in the UI and refused by the server while `FINANCE_POSTING_ENABLED` is not `true`.
- **Driver settlements** (`/accounting/settlements`): cash to settle per driver and currency (amounts the drivers recorded), discrepancies and unreturned packages flagged; prepare a settlement, count the cash and preview the difference, void. Confirm is locked.
- **Adjustments** (`/accounting/adjustments`): request a charge or credit (records only); queue of orders cancelled after an advance or delivered with a COD difference; approve (locked) / reject by someone other than the requester.
- **Statements**: merchant statement from the ledger (opening, lines, running balance, closing) on the merchant's finance tab, reusable by the merchant portal. Driver page lists settlement history.
- **Accounting dashboard**: live totals (eligible, cash held by drivers, owed to merchants from the ledger) and the automated reconciliation checks.
- Cancelling an order that is in a draft advance now takes it out of the draft.
- `FINANCE_POSTING_ENABLED=false` documented in `.env.example`.

**Not done (needs your decisions):** enabling posting; automatic amounts for cancellations / return fees (#1); FX (#4); write-offs of shortages (#7, Super Admin flow not built); voiding an approved advance (reversal flow). See the decision list in OPEN_QUESTIONS.md.

## Phase 4 — what is done

The physical custody chain is now complete: merchant → pickup employee → warehouse → driver → recipient, or back through the warehouse to the merchant. Every hand-over is a recorded scan.

### Dispatch (`/dispatch`)
- **Assign** verified warehouse packages to a driver, one at a time or in bulk, filtered by area, merchant and (for assigned packages) driver. The first assignment opens the driver's **dispatch run**; one open run per driver is enforced by the database.
- **Assignment moves nothing.** A package is handed to the driver only by its **loading scan**.
- **Reassignment** of a package already in another driver's run needs a written reason; it is recorded on the order and in the audit log. Loaded packages cannot be reassigned or unassigned (they must be checked back in first).
- Concurrent assignments of the same package to two drivers cannot both succeed (order row lock; tested).
- **Driver workload** panel (assigned-not-loaded and out-for-delivery per driver), open runs with progress, and run history.
- **Printable manifest** per run (`/dispatch/[id]/manifest`): recipients, phones, addresses, COD, loaded / not loaded, totals per currency, signature lines. Printed or saved as PDF from the browser.

### Loading scans (shared scan engine, new `DISPATCH` handler)
- Only packages assigned to this run load: `OK` → custody `WITH_DRIVER` (holder = the driver), lifecycle `OUT_FOR_DELIVERY`.
- Refused with the reason, nothing moves: unknown code, assigned to another driver (`WRONG_BATCH`, new result), not assigned, cancelled, not in the warehouse, ambiguous barcode. Repeats are `DUPLICATE`.
- Review & close: assigned packages not loaded stay in the warehouse, are flagged "not loaded" on the run and become free to assign again (note required).

### Driver app (`/driver`)
- Real actions on each package the driver holds: **Delivered** (cash received, pre-filled with the COD; a different amount needs a reason and is flagged as a COD discrepancy), **Not delivered** (reason), **Postpone** (new date + reason), **Customer refuses / cancel** (request sent to operations).
- Each action is an append-only `DeliveryAttempt` with a client action id: a retried request after a dropped connection replays instead of recording twice.
- Call, WhatsApp (prepared message) and Maps buttons; history of the driver's attempts; cash held per currency with the list of deliveries; returns to bring back.
- Drivers can only act on packages they physically hold. Operations can record on a driver's behalf with a note.

### Cancellations (Ops) — OPEN_QUESTIONS #11 default
- The driver requests; operations confirm or decline on the order page (Needs decision queue on `/returns`). Ops can also cancel directly (merchant asked) for packages in the warehouse or out for delivery.
- Orders with 3 or more failed attempts also appear in the Needs decision queue.
- **Financial effect: flags only.** Eligible orders go back to `NOT_ELIGIBLE`. If the merchant was already advanced the order becomes `ADJUSTMENT_PENDING` for accounting review. **Nothing is reversed or posted automatically** (tested).

### Returns (`/returns`)
- **Driver check-in** (new `RETURN_RECEIPT` batch): expects everything the driver holds that was not delivered. Cancelled packages become "received at warehouse"; failed and postponed packages go back to `IN_WAREHOUSE`, ready for a new run. Packages not brought back become `MISSING` (still attributed to the driver), unless operations approve that the driver keeps undelivered, non-cancelled packages overnight (OPEN_QUESTIONS #10 default). Cancelled packages can never be kept.
- **Merchant handover** (new `MERCHANT_RETURN` batch): lists the merchant's returned packages; each is scanned as it is handed over → custody `RETURNED_TO_MERCHANT`. Other merchants' and non-cancelled packages are refused. Pickup employees can run handovers assigned to them.
- Stats, open check-ins and handovers, check-in and handover history, open returns by stage.

### Other
- Order page: cancellation decisions, dispatch run banner, COD discrepancy banner, delivery attempt history, WhatsApp button with a prepared message.
- Driver cash totals everywhere now use the **amount actually collected**. Earlier demo deliveries were backfilled with collected = expected (migration `*_backfill_cod_collected`), and the database now requires a collected amount on every delivered order.
- `npm run smoke`: durable route × role authorization smoke test (needs the dev server).

## Phase 2 + 3 — what is done

Demonstrable end to end on localhost, all persisted in PostgreSQL. The steps are: create an order, open a pickup batch, scan at the merchant, close with review, receive and scan at the warehouse, view verified inventory, and view the order's full custody timeline.

### Order management (Phase 2)
- **Editing:** a dedicated edit page that shows which fields are locked and why.
  - Contact details stay editable until the order is final.
  - Merchant, barcode and currency can change only before pickup.
  - After collection, amounts need ops permission and a reason.
  - Amounts are locked once an advance is drafted.
  - Every edit has optimistic locking, a before/after audit entry and a timeline event.
- **Void** (pre-pickup only, with a reason) and **validate / reject** for orders awaiting validation.
- **CSV / Excel import:** drag-and-drop upload and a downloadable template.
  - Columns are auto-recognised.
  - The preview validates every row (phone, area, COD, duplicates in the file and in the database, fee rule).
  - On commit, valid rows are created in one transaction; the commit is idempotent.
- **Bulk actions:** export the selection to CSV (formula-safe) and bulk void (skips collected orders).
- **Order page additions:** a custody panel (current location and custodian, previous custodian, last scan), custody history, scan history (including rejected scans) and audit history (for roles with `audit.view`).

### Pickup, warehouse and scanning (Phase 3)
- **Shared scan engine:** idempotent, row-locked and transactional. It records every scan with a reason, and handlers plug in per batch type (dispatch and returns plug in later).
- **Scanner workspace:**
  - Built for USB/Bluetooth keyboard-wedge scanners: the input is always focused and never disabled.
  - Codes are queued in order; network failures are retried safely; reconnection is shown.
  - Feedback: sound (mutable), flash, live progress meter, counters, a scan log and a filterable item panel (remaining / scanned / not on list).
- **Pickup batches:**
  - Open from a dialog that shows ready counts per merchant; one open batch per merchant (DB-enforced).
  - Pickup employees see and scan only their own batches; "Refresh expected" adds new orders.
  - Review & close requires a note for unscanned items.
- **Warehouse receiving:**
  - Pick the incoming closed pickup batches (grouped by employee) and open one receipt.
  - Exceptions receipts handle found or stray packages.
  - Closing marks unreceived packages `MISSING`, attributed to the last holder.
- **Custody:** the state machine and a holder history are enforced by the database (see DATABASE.md). Inventory counts come only from custody.
- **Warehouse inventory:** tabs for In warehouse, By merchant, Recently received, Awaiting dispatch, Returns held, Missing and Receiving history (from custody records). Search by barcode, tracking code or recipient; filter by merchant, area, age and received date range.
- **Warehouse overview:** live custody KPIs, receipts in progress, awaiting dispatch by area, and recent receipts.
- **Seed:** now writes a full custody history for every demo order and links pickups to their receipts. Integrity check: 0 mismatches.

### Not changed (by design)
- No advance, offset, return-fee, cancellation-accounting, FX or shortage logic. Warehouse receipt only sets the `ELIGIBLE` flag; **no ledger entries are created anywhere in this phase** (verified in scenario B).

## Phase 1 — what is done

### Infrastructure
- **Project:** Next.js 16 App Router project with TypeScript strict mode (`noUncheckedIndexedAccess`), Tailwind 4 and ESLint.
- **Local database:**
  - Project-local PostgreSQL 18 via `embedded-postgres`, data in `.data/pg`. No system install was needed.
  - Initialised as **UTF-8**; Windows defaulted to WIN1252, which cannot store Arabic.
  - Runs on port 5433, so it never conflicts with the PostgreSQL 15 Windows service already on this machine, which was left untouched.
- **Commands:** `npm run setup` generates `.env` with random secrets, creates the databases, migrates and seeds. `npm run dev` starts the database and the app together.
- **Prisma:** Prisma 7 with the `pg` driver adapter. There are 2 migrations: the schema, and raw-SQL integrity guards.

### Database & finance foundation
- **Entities:** users, sessions, driver profiles, merchants, zones, fee rules, settings, orders, order events, batches, batch items, scan events, accounts, journal entries, ledger lines and audit logs.
- **Separate state fields:** each order keeps lifecycle, return stage, custody, merchant finance and COD status as independent fields.
- **Database guards:**
  - Append-only triggers on journals, ledger lines, order events, scan events and audit logs.
  - A deferred constraint trigger that rejects unbalanced journals (per currency) at commit.
  - A line-currency = account-currency trigger.
  - CHECK constraints on amounts, fee-rule scopes and the merchant-user ↔ merchant link.
  - A tracking-code sequence.
- **Ledger service** (`src/server/ledger/ledger.ts`): balanced posting, idempotency keys with payload-hash conflict detection, race-safe duplicate handling, reversals and derived balances. Tested independently of the UI.
- **No final policies implemented:** advance, return-fee, offset, FX and shortage logic are **intentionally absent** pending OPEN_QUESTIONS #1–#8.

### Authentication & authorization
- **Sessions:** a random 256-bit token is kept in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production). Only its SHA-256 hash is stored. Sessions slide for 7 days.
- **Login protection:** Argon2id password hashing; rate limits per IP and per account; equal timing for unknown users; audit-logged logins and failures.
- **Authorization:** a code-defined permission matrix covering all 8 roles. `requirePermission` guards every page and `authorize` every service. Order visibility is enforced at row level by `orderScope`: merchants see their own orders, drivers and pickup staff only theirs.
- **Role apps:** staff use the workspace, drivers the mobile app at `/driver`, merchants the portal at `/portal`. Each is redirected to its own home, and an unauthorized page is in place.
- **Security headers:** X-Frame-Options DENY, nosniff, Referrer-Policy and Permissions-Policy; the `X-Powered-By` header is removed.

### Design system & shell
- **Tokens:** light and dark tokens, Geist plus IBM Plex Sans Arabic fonts, tabular numbers, RTL-safe logical spacing, and `prefers-reduced-motion` respected.
- **Shell:**
  - Collapsible sidebar with a spring animation, an animated active indicator, role-filtered groups and a remembered state (keyboard `[`).
  - Mobile drawer.
  - Header with breadcrumbs, working order search (Ctrl+K), notifications (marked "Not available yet"), user menu, theme switcher and logout.
- **Components:** PageHeader, StatCard (count-up), status badges (colour + icon + label), the DataTable family, ScanStation, timeline, money display, form fields, a searchable select, overlays (dialog, drawer, menu, popover, tooltip), tabs, skeletons, empty states and toasts.
  - DataTable: server pagination, sort, URL filters, column visibility, bulk selection and mobile cards.
  - ScanStation: keyboard-wedge input with sound and visual feedback.
  - Form fields include a confirmation dialog.

### Screens

**Live:** real data, and real actions where they exist.

| Area | Screen | Status |
|---|---|---|
| Auth | Login, logout, unauthorized | Live |
| Overview | Dashboard: 10 KPIs, trend chart, status donut, attention list, recent orders and activity, driver and merchant panels, date range | Live (real queries) |
| Orders | List with search, 5 filters, sort, pagination, columns, bulk select | Live |
| Orders | Quick-add form: keyboard shortcuts, remembered merchant/area, live fee preview, duplicate-barcode check | Live |
| Orders | Order detail: state dimensions, amounts, custody panel, custody / scan / audit history, handovers, timeline, edit / void / validate | Live |
| Orders | Edit page (state-dependent locks), CSV/XLSX import with preview, CSV export, bulk void | Live |
| Pickup | Batch list with open-batch cards, new batch, recorded scanning workspace, review & close, batch history and detail | Live |
| Warehouse | Overview, receiving (select incoming batches, exceptions receipt), recorded receipt workspace, inventory (7 views), missing queue | Live |
| Merchants | List, create, edit, profile (overview, orders and financial overview tabs) | Live |
| Employees | List, filter, add user, deactivate/reactivate (sessions revoked) | Live |
| Settings | Company profile | Live |
| Settings | Delivery-fee rules: versioned, add/end, historical orders untouched | Live |
| Settings | Roles & permissions matrix | Live (read-only) |
| Dispatch | Assign / reassign / unassign, open runs, loading workspace, review & close, run history, printable manifest | Live |
| Returns | Needs-decision queue, driver check-in, merchant handover, open returns, histories | Live |
| Driver app | Today, orders, delivery actions (delivered / not delivered / postpone / cancel request), call, WhatsApp, maps, cash, returns | Live |
| Merchant portal | Overview, my orders, order tracking | Live (read-only; data isolation tested) |

**Previews:** real read-only data; the workflow is marked "Preview — Phase N" and its actions are disabled.

| Area | Screens | Phase |
|---|---|---|
| Drivers | List, detail; settlement history placeholder | 5 |
| Accounting | Dashboard with ledger-integrity check; advances projection; settlement projection; transactions (live, empty) | 5 |
| Reports | Live tables and chart; exports disabled | 7 |
| Merchant portal | Statements | 6 |

WhatsApp, printing (labels and manifests), notifications and the exchange-rate setting are visibly marked as unavailable.

### Seed data
- **Contents:** 8 fictional merchants, 22 Lebanese zones, 15 users (one per role, plus 6 drivers and 2 merchant users) and about 650 orders over 45 days, with consistent status, custody and timestamps. It also adds 3,300 timeline events, about 550 batches and about 1,950 scan events (including duplicates and unknown codes).
- **Repeatable and deterministic.** It refuses to run against production or a non-local database, and refuses to wipe non-demo orders without `--force`.
- **No ledger entries are seeded.** Delivered COD therefore shows as "with driver" and verified orders as "eligible": exactly what the system would show before Phase 5.

## Tests performed
See [TESTING.md](TESTING.md). Summary (2026-11-18): **113/113 automated tests pass** (14 files) against real PostgreSQL, including the extended 100-order end-to-end test. Typecheck, lint and the production build pass. All 7 migrations apply to an empty database with no drift. The route × role smoke test (50 routes × 8 roles = 376 checks) shows 0 mismatches.

## Known issues / notes
- **Not built yet in the scanning area:**
  - Printed labels for invoices without a barcode (orders can always be scanned by tracking code).
  - Manual column mapping in the import (columns are matched by name only).
- **Real scanner hardware** has not been tested. The workspace was exercised with keyboard input exactly as a wedge scanner sends it.
- **The pickup employee's order access** is still `pickupAgentId`-scoped. They see order details only after collecting, while batch pages show the expected list.
- **Node 20 is past end-of-life** (April 2026). The app builds, tests and runs on Node 20.19.5 here; production must use Node 22 or 24 LTS (installing it is a server administration step). Vitest is pinned to 4 because Vitest 5 needs Node 22.
- **Posting money is switched off** (`FINANCE_POSTING_ENABLED`). Advances can be drafted and settlements prepared, but nothing is approved, paid or posted until the financial policies are confirmed.
- **Not built (each waits for a decision)**: automatic cancellation / return-fee amounts (#1), currency conversion (#4), shortage write-off (#7), compensation for lost packages (#20), printed labels (#12, optional), merchant self-service order creation (#14), Arabic translation (#15). Voiding an approved advance is not built: corrections after approval go through adjustments, which keeps the ledger append-only.
- **Streaming redirects:** when a signed-in user opens a page their role can't access, the server sends HTTP 200 with an in-page redirect to `/unauthorized`, because the page streams. No page data is sent (the guard runs before any query). The smoke test checks this explicitly.
- **Dashboard "today" figures** follow Beirut time. Late at night they are naturally low. Re-running `npm run db:seed` re-anchors the demo data to the current time.
- **Fictional phone numbers** use real Lebanese prefixes and could belong to real people. WhatsApp sending is not enabled, so nothing is sent to them.
- **Brand:** "Relay" is a placeholder product name until the client's brand is supplied (OPEN_QUESTIONS #16).
- **Arabic:** the UI is RTL-ready, but Arabic translations are not done yet (OPEN_QUESTIONS #15).

## Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1. Foundation | Infrastructure, auth, design system, ledger core, shell | ✅ |
| 2. Orders & merchants | CSV/XLSX import with validation preview; order edit and void; bulk actions | ✅ (merchant-user invites moved to Phase 6) |
| 3. Pickup & warehouse | Batch creation, idempotent recorded scans, receipt verification, missing/unexpected handling, scan concurrency tests | ✅ |
| 4. Dispatch & drivers | Dispatch batches, loading scans (new scan handler), manifests (print / PDF), driver delivery actions, attempts, returns back to warehouse and to the merchant | ✅ |
| 5. Accounting | Advances, adjustments & offsets, returns finance, settlements, statements | 🟡 Infrastructure done; posting waits for OPEN_QUESTIONS #1–#8 |
| 6. Merchant portal & WhatsApp | Statements, returns, merchant-safe tracking, wa.me templates with "initiated" tracking | ✅ (merchant self-service order creation not built — OPEN_QUESTIONS #14 recommends phase 2) |
| 7. Reporting & polish | Exports, financial reports, Arabic, dark-mode polish | ✅ (Arabic translation pending #15) |
| 8. QA & deployment | E2E workflow test, migration check, security review, deployment guide, backups (**deployment only with explicit approval**) | ✅ locally · deployment pending approval |

## Next recommended milestone

1. **Answer OPEN_QUESTIONS #1–#8** (money). Then the policy values in `src/domain/finance-policy.ts` are set to your answers, the finance tests are re-run with the confirmed rules, and `FINANCE_POSTING_ENABLED=true` is switched on.
2. **Choose hosting and a domain** (#18) and approve the deployment in [DEPLOYMENT.md](DEPLOYMENT.md).
3. Answer #12–#17 and #19 (barcodes, Arabic scope, brand, existing data, volume), then a short pilot with one merchant and two drivers.
