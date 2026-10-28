# Architecture

> Status: **Phase 1 implemented.** See §9 for how the implementation differs from the original proposal.

## 1. Context and constraints

| Constraint | Consequence for the design |
|---|---|
| Solo developer, ~$1,600 fixed budget | One deployable app, one database, no microservices, no paid APIs |
| Financial correctness is the top priority | Double-entry ledger, append-only journal, DB-level uniqueness for idempotency, decimal money |
| Daily operational use by scanner-wielding staff | Scan endpoints must be fast (<150 ms server time), idempotent, keyboard-wedge friendly |
| Drivers on phones, often weak mobile data | Mobile-first driver pages, small payloads, retry-safe mutations |
| Lebanon: USD + LBP, WhatsApp-centric, Arabic/English | Per-currency accounts, explicit FX records, wa.me links, RTL-ready UI |
| Client pays hosting separately, no maintenance contract | Boring, self-explanatory stack; cheap VPS; automated backups; good docs |

## 2. Recommended architecture: modular Next.js monolith

**Decision:** a single Next.js (App Router, TypeScript) application containing the UI, the API, and a framework-independent domain layer, backed by PostgreSQL via Prisma.

### Tradeoffs considered

| Option | Pros | Cons | Verdict |
|---|---|---|---|
| **Modular Next.js monolith** (chosen) | One codebase, one deploy, one set of types end-to-end, server actions remove most API boilerplate, cheapest hosting | Must be disciplined so business logic doesn't leak into React components; long-running jobs need care | ✅ Best fit for budget + solo dev |
| Next.js frontend + separate Node API (Fastify/NestJS) | Clear backend boundary; API reusable by a future native app | Two deploys, two auth surfaces, CORS/CSRF complexity, duplicate types, ~25–35% more work | ❌ Not justified now |
| Microservices | Independent scaling | Massive overhead, distributed transactions for money | ❌ Rejected |

**How we keep the door open:** all business logic lives in `src/server/modules/*` as plain TypeScript services that take a `ctx` (actor, permissions, db transaction) and validated input. Server actions and route handlers are thin adapters. If a native app or separate API is ever needed, the services move into a standalone server with no rewrite.

## 3. Layering

```
┌──────────────────────────────────────────────────────────────┐
│  UI (React Server Components + client islands)               │
│  app/(admin)  app/(warehouse)  app/driver  app/portal        │
├──────────────────────────────────────────────────────────────┤
│  Adapters: Server Actions (forms)  ·  Route Handlers /api/v1 │
│  (scan endpoints, exports, imports, file uploads)            │
├──────────────────────────────────────────────────────────────┤
│  Guard: session → actor → permission check → Zod validation  │
├──────────────────────────────────────────────────────────────┤
│  Domain services (src/server/modules/*)                      │
│  orders · scanning · batches · delivery · returns ·          │
│  advances · adjustments · settlements · ledger · merchants · │
│  users · reports · whatsapp · settings · audit               │
├──────────────────────────────────────────────────────────────┤
│  Pure domain core (src/domain/*) — no I/O, 100% unit-tested  │
│  money · state machines · fee resolution · advance calc ·    │
│  phone normalization · ledger posting rules                  │
├──────────────────────────────────────────────────────────────┤
│  Prisma + PostgreSQL (constraints, partial unique indexes,   │
│  append-only triggers on journal tables)                     │
└──────────────────────────────────────────────────────────────┘
```

Rules:
1. React components never call Prisma directly for mutations; they call services through actions/handlers.
2. Every service function starts with `authorize(ctx, 'permission.key')` — the backend is the security boundary, hidden buttons are cosmetic only.
3. Every merchant-scoped query goes through `scope(ctx)` which forcibly injects `merchantId` for merchant users. Tests assert cross-merchant access returns 404.
4. Every financial mutation runs in one DB transaction and carries an idempotency key.

## 4. Technology choices

| Concern | Choice | Why |
|---|---|---|
| Framework | Next.js (current stable, pinned at setup), React, TypeScript strict | Requested; one deployable |
| Styling | Tailwind CSS v4 + CSS variable design tokens | Fast, consistent, themeable (light/dark, RTL) |
| Components | shadcn/ui (Radix primitives) — customized, not default-looking | Accessible primitives, we own the code |
| Tables | TanStack Table + server-side pagination/filter/sort | Enterprise table features without lock-in |
| Forms | React Hook Form + Zod (same schemas on server) | Keyboard-fast forms, shared validation |
| Animation | Motion (Framer Motion) with `prefers-reduced-motion` respected | Requested; disabled on scan screens' hot paths |
| Charts | Recharts | Requested; adequate for dashboards |
| DB / ORM | PostgreSQL 16 + Prisma | Requested; raw SQL migrations for partial indexes & triggers |
| Money | `NUMERIC(18,2)` in DB, `decimal.js` in code, a `Money {amount, currency}` type | No floating point anywhere money is touched |
| Auth | Own session implementation: random 256-bit token, SHA-256 hash stored in `Session`, `HttpOnly; Secure; SameSite=Lax` cookie, sliding expiry | Small, auditable, no paid provider; avoids Auth.js credentials-provider limitations |
| Password hashing | Argon2id (`@node-rs/argon2`, prebuilt on Windows/Linux) | Current best practice |
| i18n | `next-intl`, `dir="rtl"` for Arabic, Tailwind logical properties (`ms-*`, `pe-*`) | English + Arabic from day one in the architecture |
| Phone numbers | `libphonenumber-js` with default region `LB` | Correct +961 handling without mangling foreign numbers |
| Excel import/export | `exceljs` | Free, streams large files |
| PDF | `@react-pdf/renderer` (statements, manifests, settlement reports) | Server-side, no headless browser needed |
| Camera scanning (optional) | Native `BarcodeDetector` API, fallback `@zxing/browser` | No vendor SDK |
| Tests | Vitest (unit + integration against a real Postgres test DB), Playwright (E2E) | Financial logic tested against real constraints, not mocks |
| Logging | `pino` JSON logs → file/stdout, rotated | Free, greppable |

## 5. Key technical mechanisms

### 5.1 Scan pipeline (pickup, warehouse receive, dispatch load, return receive, merchant return)

1. Scan input is an always-focused `<input>`; keyboard-wedge scanners type the code + `Enter`. Focus is reclaimed on blur, modal close and after every scan.
2. Client generates a `clientScanId` (UUID) per scan and POSTs `{batchId, code, clientScanId}` to `/api/v1/scans`. Retries reuse the same id → idempotent.
3. Server, in one transaction:
   - Inserts a `ScanEvent` (unique on `clientScanId`; replay returns the stored result).
   - Resolves the code → order (barcode lookup scoped to the batch's merchant where applicable).
   - Locks the order row (`SELECT … FOR UPDATE`) and validates the custody transition via the pure state machine.
   - Upserts the `BatchItem` (unique `(batchId, orderId)` → duplicate scan returns `DUPLICATE`, never double-moves custody).
   - Updates custody + `version`, appends `OrderEvent`.
4. Response: `OK | DUPLICATE | UNKNOWN | WRONG_MERCHANT | NOT_EXPECTED | INVALID_STATE` + progress counters. Client plays a Web Audio tone (no audio files) and flashes a status colour + icon + text (never colour alone).

Two employees scanning the same package concurrently: the row lock serialises them; the second gets `DUPLICATE` or `INVALID_STATE`. Covered by an integration test (scenario 19).

### 5.2 Financial posting

All money movement goes through `ledger.post(journal)` which:
- validates that lines balance to zero **per currency**,
- inserts `JournalEntry` with a unique `idempotencyKey` (e.g. `advance:approve:{advanceId}`, `payment:{clientPaymentId}`),
- inserts `LedgerLine`s,
- is the only code path that writes these tables. A Postgres trigger rejects `UPDATE`/`DELETE` on journal tables; corrections are reversal journals.

See [FINANCIAL_ACCOUNTING.md](FINANCIAL_ACCOUNTING.md).

### 5.3 State changes

Three independent state machines (lifecycle, custody, financial) live in `src/domain/state/*` as transition tables. Services call `assertTransition(machine, from, to, actorRole)`. Updates use `WHERE id = ? AND version = ?` (optimistic) or row locks (scans, money) to stay concurrency-safe. See [BUSINESS_RULES.md](BUSINESS_RULES.md).

### 5.4 WhatsApp

No paid API. `buildWhatsAppLink(phone, templateKey, order, locale)` → `https://wa.me/9613123456?text=…`. Clicking records a `WhatsAppAction` with status **INITIATED** (never "sent"). A "Copy message" button is always available.

### 5.5 Security checklist

- Backend authorization on every action/handler; merchant isolation enforced in `scope()` + tested.
- CSRF: `SameSite=Lax` cookies + Origin/Host check on all mutating route handlers (server actions already enforce this).
- Rate limiting on login and scan endpoints (in-memory token bucket; single instance makes this sufficient).
- Login lockout/backoff; session revocation on password change or user deactivation.
- Uploads: size limit, MIME sniffing, images/PDF only, stored outside web root with random names, served via an authorized handler.
- Audit log for every privileged or financial action (who, what, before/after, IP, time).
- Secrets only in environment variables; `.env.example` committed, `.env` never.

### 5.6 Performance

- Indexes on `orders(barcode)`, `orders(merchant_id, status, created_at)`, `orders(custody, custody_holder_id)`, `batch_items(batch_id)`, `ledger_lines(account_id, created_at)`, etc. (see DATABASE.md).
- Server-side pagination everywhere; keyset pagination for large order lists.
- Dashboard aggregates via indexed `GROUP BY` queries; materialized daily snapshots only if measured slow.
- Thousands of orders/day is well within a single 2 vCPU / 4 GB VPS.

## 6. Proposed source layout

```
/prisma
  schema.prisma
  migrations/               # incl. raw SQL: partial unique indexes, append-only triggers
  seed.ts                   # realistic demo data (merchants, drivers, orders)
/src
  /app
    /(auth)/login
    /(admin)/…              # dashboard, orders, merchants, accounting, settings…
    /(warehouse)/…          # scan stations (desktop/tablet)
    /driver/…               # mobile-first, bottom navigation
    /portal/…               # merchant portal
    /api/v1/…               # scans, imports, exports, files
  /components
    /ui                     # design-system primitives
    /data-table             # shared enterprise table
    /scan                   # shared scan station component (used by all 5 scan flows)
    /charts  /layout  /status
  /domain                   # pure logic, no I/O
    money.ts  phone.ts  fees.ts  advance-calc.ts
    /state  order-lifecycle.ts  custody.ts  financial.ts
  /server
    db.ts  auth/  guard.ts  audit.ts
    /modules/<domain>/{service.ts, schemas.ts, queries.ts}
  /i18n  en.json  ar.json
/tests
  /unit  /integration  /e2e
/docs
```

## 7. Deployment plan (proposal, not executed without approval)

**Recommended:** one small VPS (e.g. Hetzner CX22 ≈ €4–6/month or DigitalOcean $6–12) running Docker Compose:

- `app` — Next.js production build (`node server.js`, standalone output)
- `db` — PostgreSQL 16 with a persistent volume
- `caddy` — reverse proxy with automatic HTTPS (Let's Encrypt)
- `backup` — nightly `pg_dump` → compressed, encrypted, uploaded to cheap object storage (Backblaze B2 / Hetzner Storage Box, ~$1/month), 30-day retention; weekly restore test script.

Why not Vercel + managed DB: Vercel's free tier forbids commercial use, and managed Postgres free tiers sleep or cap storage. A VPS is cheaper and predictable at this scale. Migrations run with `prisma migrate deploy` during release.

## 8. Local development

- **Database:** no system install is required. The `embedded-postgres` npm package runs PostgreSQL from `node_modules`, with data in `.data/pg` and listening on `127.0.0.1:5433`.
  - It is initialised as UTF-8, the C locale and SCRAM authentication, with credentials generated into `.env` by `npm run setup`.
  - This machine also has a PostgreSQL 15 Windows service. It was left untouched, because using it would require its superuser password.
  - Any PostgreSQL can be used instead by changing `DATABASE_URL`.
- **Node:** 20.19+. Node 22 or 24 LTS is recommended, since Node 20 is past end-of-life.

## 9. Phase 1 implementation notes (decisions made during build)

| Topic | Decision | Why |
|---|---|---|
| Versions | Next.js 16.4, React 19.3, Prisma 7.10 (driver adapter `@prisma/adapter-pg`), Tailwind 4.3, Zod 4, Vitest 4 | Current stable releases compatible with Node 20.19 |
| Prisma client | Generated to `src/generated/prisma`; DB URL in `prisma.config.ts` | Prisma 7 conventions |
| Route protection | No middleware/proxy. Layouts and pages call `requirePermission`; services call `authorize` | Avoids duplicating rules, and keeps the server action and page checks in one place |
| Tables | Own server-rendered `DataTable` (URL-driven state) instead of TanStack Table | Server pagination is the norm here; less client JS, fewer dependencies |
| Components | shadcn-style components written in-house on top of the `radix-ui` package | Full control of the look; no CLI scaffolding |
| Fonts | Geist (Latin) + IBM Plex Sans Arabic | More distinctive than Inter; Arabic coverage ready |
| Brand | Placeholder "Relay"; the company name comes from Settings | Client brand pending (OPEN_QUESTIONS #16) |
| Scan stations | Phase 1 runs them in **lookup mode**: real barcode resolution, nothing recorded | The recorded idempotent pipeline is Phase 3; no fake custody changes |
| Ledger | `postJournal` handles races with a unique key plus a payload hash. The DB re-checks balance at commit with a deferred constraint trigger | Defence in depth: holds even if a future code path bypasses the service |
| Quick-add form | Client-only render (`next/dynamic`, `ssr:false`) | Reads the remembered merchant/area from browser storage without hydration mismatches |

## 10. Phase 2 + 3 implementation notes

| Topic | Decision | Why |
|---|---|---|
| Custody enforcement | Every change goes through `moveCustody()` (`src/server/modules/custody/custody.ts`), which writes a `custody_events` row before updating the order. A DB trigger refuses any custody or holder change without a matching event in the same transaction (`txid_current()`), and refuses forbidden transitions | Custody is the basis of inventory and of merchant-advance eligibility, so it must hold even if a future code path or a manual SQL edit skips the service |
| Scan engine | One `recordScan()` (`src/server/modules/scanning/engine.ts`) with a handler per batch type (`pickup-handler.ts`, `receipt-handler.ts`). The engine does auth, idempotent replay, the batch share-lock, the ScanEvent row and the transaction; handlers resolve the code, lock the order and decide | Dispatch, return receipt and merchant handover will be new handlers, not new pipelines |
| Idempotency | The client creates a scan id per code (works on plain-http LAN devices) and retries network failures with the same id. The server replays the stored result; a racing duplicate hits the unique key and is replayed too | Unreliable warehouse Wi-Fi must never double-move a package |
| Concurrency | `SELECT … FOR UPDATE` on the order; `FOR SHARE` on the batch while scanning, `FOR UPDATE` when closing | Simultaneous scans serialise; a close never interleaves with an in-flight scan |
| Scanner UI | The input is never disabled. Codes are queued and sent in order; counts come from the server response. Sound can be muted (per device). The close dialog reads the same live state | Wedge scanners type faster than a round trip; disabling the input would drop characters |
| Barcode resolution | Pickup resolves only within the batch's merchant. Receipts prefer expected orders. Anything still ambiguous is refused (`AMBIGUOUS`) and the tracking code is asked for | Never attach a package to the wrong merchant silently (scenario E) |
| Missing packages | Custody `MISSING` keeps the last holder. Resolution is a scan in any receipt (an "exceptions receipt" exists for this) | Accountability without a separate override workflow; manual found/lost overrides are left for later |
| Import | Own RFC 4180 CSV parser (`src/lib/csv.ts`) plus `read-excel-file` for `.xlsx`. Validated twice (preview and commit, both server-side). Committed in one transaction with an idempotency key | No large spreadsheet dependency; the client preview is never trusted |
| Server-action body size | `experimental.serverActions.bodySizeLimit = 3mb` | Imports up to 2 MB are uploaded through a server action |
