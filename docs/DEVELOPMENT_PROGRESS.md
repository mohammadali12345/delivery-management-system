# Development Progress & Roadmap

_Last updated: 2026-10-28_

## Current status

| Phase | Status |
|---|---|
| 0 — Discovery & architecture | ✅ Done. Open business questions still pending (see [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md)) |
| **1 — Foundation** | ✅ **Implemented and verified locally** (details below) |
| 2 — Orders & merchants (remaining) | 🟡 Core is live (create, list, search, filter, detail, merchants CRUD). Remaining: CSV/XLSX import, order edit & void |
| 3–8 | ⚪ Not started. Screens for these modules exist as clearly labelled **previews** |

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
| Orders | Order detail: 3 state dimensions, amounts, handovers, timeline | Live |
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
| Pickup | Batch list, batch detail, scanner (lookup mode) | 3 |
| Warehouse | Overview, receiving scanner (lookup), inventory (live list) | 3 |
| Dispatch | Ready-to-dispatch selection and driver picker; "Assign" disabled | 4 |
| Drivers | List, detail; settlement history placeholder | 4–5 |
| Returns | Overview by stage, return scanner (lookup) | 3–5 |
| Accounting | Dashboard with ledger-integrity check; advances projection; settlement projection; transactions (live, empty) | 5 |
| Reports | Live tables and chart; exports disabled | 7 |
| Driver app | Delivery actions disabled | 4 |
| Merchant portal | Statements | 6 |

Order import, WhatsApp, printing, notifications and the exchange-rate setting are visibly marked as unavailable.

### Seed data
- **Contents:** 8 fictional merchants, 22 Lebanese zones, 15 users (one per role, plus 6 drivers and 2 merchant users) and about 650 orders over 45 days, with consistent status, custody and timestamps. It also adds 3,300 timeline events, about 550 batches and about 1,950 scan events (including duplicates and unknown codes).
- **Repeatable and deterministic.** It refuses to run against production or a non-local database, and refuses to wipe non-demo orders without `--force`.
- **No ledger entries are seeded.** Delivered COD therefore shows as "with driver" and verified orders as "eligible": exactly what the system would show before Phase 5.

## Tests performed
See [TESTING.md](TESTING.md). Summary: 44/44 automated tests pass. Typecheck, lint and the production build all pass. The 8-role × 38-route authorization smoke test passes, and the browser checks pass.

## Known issues / notes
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
| 2. Orders & merchants | CSV/XLSX import with validation preview; order edit (before warehouse) and void; merchant-user invites | Next |
| 3. Pickup & warehouse | Batch creation, idempotent recorded scans, receipt verification, missing/unexpected handling, scan concurrency test | |
| 4. Dispatch & drivers | Dispatch batches, loading scans, manifests (PDF), driver delivery actions, attempts | |
| 5. Accounting | Advances, adjustments & offsets, returns finance, settlements, statements. **Blocked on OPEN_QUESTIONS #1–#8** | |
| 6. Merchant portal & WhatsApp | Statements, merchant order creation, wa.me templates with "initiated" tracking | |
| 7. Reporting & polish | Exports, financial reports, Arabic, dark-mode polish | |
| 8. QA & deployment | Playwright E2E, performance, VPS deployment with backups (**only with explicit approval**) | |

## Next recommended milestone
**Phase 3 (pickup and warehouse scanning)** gets the most operational value next. It turns the existing preview scan stations into the recorded, idempotent custody pipeline that the financial phase depends on. The Phase 2 leftovers (CSV import, order edit/void) are small and can be done first or alongside.

In parallel, the client should answer OPEN_QUESTIONS #1–#8 so that Phase 5 isn't blocked.
