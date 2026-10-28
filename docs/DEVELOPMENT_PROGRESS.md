# Development Progress & Roadmap

_Last updated: 2026-10-28 (Phase 2 + 3)_

## Current status

| Phase | Status |
|---|---|
| 0 — Discovery & architecture | ✅ Done. Open business questions still pending (see [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)) |
| **1 — Foundation** | ✅ **Implemented and verified locally** (details below) |
| **2 — Orders & merchants** | ✅ **Implemented and verified** (edit with state rules, void, validate, CSV/XLSX import, export, bulk void) |
| **3 — Pickup & warehouse** | ✅ **Implemented and verified** (recorded scans, custody tracking, pickup batches, warehouse receipts, inventory, missing queue) |
| 4–8 | ⚪ Not started. Screens for these modules exist as clearly labelled **previews** |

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
| Driver app | Today, orders, order detail (call, maps), returns, cash | Live (read-only) |
| Merchant portal | Overview, my orders, order tracking | Live (read-only; data isolation tested) |

**Previews:** real read-only data; the workflow is marked "Preview — Phase N" and its actions are disabled.

| Area | Screens | Phase |
|---|---|---|
| Dispatch | Ready-to-dispatch selection and driver picker; "Assign" disabled | 4 |
| Drivers | List, detail; settlement history placeholder | 4–5 |
| Returns | Overview by stage, return scanner (lookup) | 4–5 |
| Accounting | Dashboard with ledger-integrity check; advances projection; settlement projection; transactions (live, empty) | 5 |
| Reports | Live tables and chart; exports disabled | 7 |
| Driver app | Delivery actions disabled | 4 |
| Merchant portal | Statements | 6 |

WhatsApp, printing (labels and manifests), notifications and the exchange-rate setting are visibly marked as unavailable.

### Seed data
- **Contents:** 8 fictional merchants, 22 Lebanese zones, 15 users (one per role, plus 6 drivers and 2 merchant users) and about 650 orders over 45 days, with consistent status, custody and timestamps. It also adds 3,300 timeline events, about 550 batches and about 1,950 scan events (including duplicates and unknown codes).
- **Repeatable and deterministic.** It refuses to run against production or a non-local database, and refuses to wipe non-demo orders without `--force`.
- **No ledger entries are seeded.** Delivered COD therefore shows as "with driver" and verified orders as "eligible": exactly what the system would show before Phase 5.

## Tests performed
See [TESTING.md](TESTING.md). Summary: **66/66 automated tests pass**, including workflow scenarios A–G against real PostgreSQL. Typecheck, lint and the production build (46 routes) pass. Migration status is clean. The 8-role × 46-route authorization smoke test shows 0 mismatches. The end-to-end browser walkthrough passed.

## Known issues / notes
- **Not built yet in the scanning area:**
  - A supervisor override for missing packages (mark found or lost without a scan). Today a missing package is resolved by scanning it.
  - Printed labels for invoices without a barcode (orders can always be scanned by tracking code).
  - Manual column mapping in the import (columns are matched by name only).
- **Real scanner hardware** has not been tested. The workspace was exercised with keyboard input exactly as a wedge scanner sends it.
- **The pickup employee's order access** is still `pickupAgentId`-scoped. They see order details only after collecting, while batch pages show the expected list.
- **Node 20 is past end-of-life** (April 2026). The app runs on Node 20.19.5, but upgrading to Node 22 or 24 LTS is recommended before deployment. Vitest 5 and some Prisma internals already prefer Node 22, so the project pins Vitest 4.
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
| 4. Dispatch & drivers | Dispatch batches, loading scans (new scan handler), manifests (PDF), driver delivery actions, attempts, returns back to warehouse | **Next** |
| 5. Accounting | Advances, adjustments & offsets, returns finance, settlements, statements. **Blocked on OPEN_QUESTIONS #1–#8** | |
| 6. Merchant portal & WhatsApp | Statements, merchant order creation, wa.me templates with "initiated" tracking | |
| 7. Reporting & polish | Exports, financial reports, Arabic, dark-mode polish | |
| 8. QA & deployment | Playwright E2E, performance, VPS deployment with backups (**only with explicit approval**) | |

## Next recommended milestone
**Phase 4 (dispatch & drivers).** It reuses the scan engine as a new `DISPATCH` handler: a loading scan moves `AT_WAREHOUSE → WITH_DRIVER`. It also covers driver delivery actions and attempts, and the return scan back to the warehouse. Together these complete the physical custody chain.

In parallel, OPEN_QUESTIONS #1–#8 still block Phase 5 (advances, returns finance, settlements). Warehouse-verified orders are already flagged `ELIGIBLE` and ready for it.
