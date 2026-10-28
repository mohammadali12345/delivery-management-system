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

## Suites (Phase 1)

| File | Kind | What it proves |
|---|---|---|
| `tests/unit/domain.test.ts` | Unit (no I/O) | Decimal money with no floating-point drift; USD/LBP can never be mixed; strict amount parsing per currency; Lebanese phone normalisation without mangling foreign numbers; fee-rule priority and effective dates; lifecycle / custody / finance state machines; permission matrix (drivers and merchants can't touch money; only the Super Admin and Accountant can post to the ledger) |
| `tests/integration/ledger.test.ts` | Integration (real PostgreSQL) | Balanced posting; derived balances; app-level rejection of unbalanced, cross-currency, single-line, zero and sub-cent journals; idempotent replays; key-reuse conflicts; **8 concurrent duplicate posts produce exactly one journal**; database refuses UPDATE/DELETE on posted entries; database rejects unbalanced journals and currency mismatches **even when the service is bypassed**; reversals (once only, never of a reversal, reason required) |
| `tests/integration/orders.test.ts` | Integration | Order registration (tracking codes, E.164 phones, fee snapshot, timeline event); changing the default fee never alters existing orders; per-merchant barcode uniqueness; validation messages; fee override needs financial permission; merchants, drivers and accountants cannot register orders; order history is append-only; **merchant data isolation** (scenario 13); driver and pickup scoping; Argon2 hashing; user-admin rules |

## Latest results (2026-10-28)

| Check | Result |
|---|---|
| `npm run test` | **44 / 44 passed** (3 files) |
| `npm run typecheck` | Pass, no errors |
| `npm run lint` | Pass, no errors or warnings |
| `npm run build` (production) | Pass, 41 routes |
| Migrations on a clean database | Pass (the test setup drops the schema and applies all migrations on every run) |
| Route/role smoke test | Pass: 38 routes × 8 roles. No 5xx and no error pages. Every access outcome matches the permission matrix |
| Browser checks (built-in browser) | Pass. Details below |

The browser checks covered:
- login, wrong-password error and logout;
- the dashboard loading seeded data;
- quick-add order creation, including the Ctrl+Enter shortcut, remembered merchant and area, and the live duplicate-barcode warning;
- order search and order detail;
- the scan station (known and unknown barcodes);
- mobile layout at 375 px (no horizontal overflow, card tables, drawer navigation);
- driver app sign-in.

The role smoke test is a development script, not part of `npm run test`. It needs the running dev server. Phase 8 will turn it into Playwright E2E tests.

## Not yet covered

- Playwright E2E suite (Phase 8).
- Scan-pipeline concurrency (scenario 19). That pipeline is built in Phase 3.
- Financial workflow scenarios 4–12 and 16–18. Those workflows are built in Phase 5, once the policies are confirmed.
