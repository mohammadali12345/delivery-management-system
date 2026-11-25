# Midnight Logistics — system-wide preview

Approved direction (Midnight Logistics, Premium Dark Operations UI) applied to every screen of
the Waybill preview. The current design (`/dashboard`, `/orders`, … `/portal`, `/driver`) is
unchanged; the preview lives under `/preview`.

## How it is built

- **Tokens** (`src/app/globals.css`): `.v2` holds *Midnight Day* (light companion) and
  `.dark .v2` holds *Midnight* (dark). The navigation rail (`.wb-rail`) is Midnight in both.
  Every shared component reads these tokens, so the current screens restyle without copies.
- **Theme**: the preview keeps its own setting (`wb-theme`, default dark) through
  `src/components/providers.tsx`; the current design keeps `theme` (default light).
- **Midnight layer** (`globals.css`, "Midnight Logistics layer"): card lighting, the lit primary
  button (`[data-variant="primary"]`), glass secondary buttons, rail, top bar, tables, menus,
  dialogs, the route band (`.mn-hero`), chart glow, sparks, meter, ticked tracks. Reduced motion
  is handled by the global rule plus `useReducedMotion` for SVG parcels.
- **Screens**: Dashboard, Shipments, Order details, Warehouse, Receiving and Accounting are native
  Waybill pages. Every other screen has a preview twin (`src/app/(app-v2)/preview/**/page.tsx`,
  `(portal-v2)`, `(driver-v2)`) that renders the current screen unchanged after the same
  `requirePermission` check. No business logic is duplicated.
- **Navigation stays in the preview**: `src/lib/preview-path.ts` maps a current URL to its
  twin; `PreviewLinks` routes clicks on links rendered by shared screens; `useAppRouter`
  (`src/components/shell/use-app-router.ts`) does the same for `router.push`. Exports, downloads
  and the print manifest keep their original URLs.
- **Dashboard**: route band with the shipment network, figure cards with sparks and the success
  meter, interactive volume chart, state bar, drivers, outcomes, COD and cash position.
  The visual lab (`/preview/lab`) is retired and redirects here.

## Checks

`tsc`, `eslint`, 113 unit tests, `npm run smoke` (96 routes × 8 roles = 720 checks, 0
mismatches; preview twins use the same sample records), `next build`.
