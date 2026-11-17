# Delivery Management System

Delivery and logistics management for a Lebanese delivery company. It covers orders, merchant pickups, warehouse scanning, dispatch, a mobile driver app, cash-on-delivery, returns, merchant advance payments, driver cash reconciliation, a merchant portal and WhatsApp click-to-chat.

**Status:** Phases 1–8 are implemented and verified locally (113 automated tests, route × role smoke test, production build). **Posting money is switched off** until the business confirms the financial policies in [docs/OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md) #1–#8 and #20. Not deployed. See [docs/DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Quick start (Windows, macOS, Linux)

Requirements: Node.js 20.19+ (22 or 24 LTS recommended) and npm. **No PostgreSQL or Docker install is needed.** The project runs its own PostgreSQL from `node_modules` (the `embedded-postgres` package), with data stored in `./.data/pg`.

```bash
npm install
npm run setup
npm run dev
```

`npm run setup` runs once. It:
- generates `.env` with random local secrets,
- creates the UTF-8 database,
- applies migrations,
- seeds the demo data.

`npm run dev` starts the database and the app together. Open http://localhost:3000. If port 3000 is busy, Next.js prints the port it used instead.

Stop everything with **Ctrl+C** in the terminal running `npm run dev`. If the database outlives that terminal, stop it with `npm run db:stop`.

### Development sign-in

The seed creates one account per role, for example `superadmin@dev.local`, `ops@dev.local`, `dataentry@dev.local`, `pickup1@dev.local`, `warehouse@dev.local`, `accountant@dev.local`, `driver1@dev.local` and `merchant.cgc@dev.local`.

- Every dev account uses the same password: the `SEED_DEV_PASSWORD` value in your local `.env`. That file is generated per machine and never committed.
- In development, the login page lists these accounts. The list is never shown in production.
- All seeded people, merchants and phone numbers are fictional. Orders are flagged `isDemo` and marked **Demo data** in the UI.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start the embedded PostgreSQL and the Next.js dev server |
| `npm run setup` | One-time setup: `.env`, database, migrations, seed |
| `npm run db:start` / `npm run db:stop` | Run or stop only the embedded database |
| `npm run db:migrate` | Create or apply migrations during development |
| `npm run db:seed` | Rebuild the demo data. Refuses if real (non-demo) orders exist; add `-- --force` to wipe them anyway |
| `npm run test` | Unit and integration tests against a separate `delivery_test` database |
| `npm run typecheck` · `npm run lint` · `npm run check` | Static checks (`check` runs all three plus tests) |
| `npm run build` · `npm start` | Production build and server |
| `npm run smoke` | Route × role authorization smoke test (needs the dev server running) |
| `npm run create-admin -- --email … --name "…"` | Create the first Super Admin on a fresh production database (the seed never runs there) |

### Using a different PostgreSQL

To use another PostgreSQL server (for example the Windows PostgreSQL service, or Docker), point `DATABASE_URL` and `TEST_DATABASE_URL` in `.env` at it. Then run `npm run db:deploy && npm run db:seed` and start with `npm run dev:next`.

## Documentation

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Stack, layering, scan & posting mechanisms, security, deployment plan, Phase 1 implementation notes |
| [docs/BUSINESS_RULES.md](docs/BUSINESS_RULES.md) | Workflow, the three state machines, stage rules, non-negotiable rules |
| [docs/FINANCIAL_ACCOUNTING.md](docs/FINANCIAL_ACCOUNTING.md) | Double-entry ledger, advances, offsets, settlements, worked examples |
| [docs/DATABASE.md](docs/DATABASE.md) | ERD, entities, constraints, what is implemented |
| [docs/USER_ROLES.md](docs/USER_ROLES.md) | Permission matrix |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Visual identity, tokens, components, screens |
| [docs/TESTING.md](docs/TESTING.md) | Test strategy, how to run tests, latest results |
| [docs/DEVELOPMENT_PROGRESS.md](docs/DEVELOPMENT_PROGRESS.md) | Progress tracker, known issues, next milestone |
| [docs/OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md) | Business rules awaiting confirmation (provisional defaults marked) |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Server requirements, environment, installation, updates, backups and restore, go-live checklist |
| [docs/TRAINING.md](docs/TRAINING.md) | Role-by-role guide for staff, drivers and merchants |

## Stack

Next.js 16 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS 4 · Radix UI primitives (shadcn-style, owned in `src/components/ui`) · Motion · Recharts · Lucide · PostgreSQL · Prisma 7 · Zod · Argon2 · Vitest
