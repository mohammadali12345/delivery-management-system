# Design System & Screen Inventory

> Status: **Implemented in Phase 1** (`src/app/globals.css`, `src/components/ui`, `src/components/app`, `src/components/shell`). The brand name and logo are still pending ❓; "Relay" is a placeholder.

## 1. Visual direction — "Calm control room"

An original identity built for people who stare at it eight hours a day: dark, quiet navigation; bright, airy work surfaces; colour reserved for meaning. Precision over decoration — tabular numbers, crisp 1px borders, soft layered shadows, generous but disciplined spacing.

### Tokens (CSS variables, light / dark)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--nav` | `#0B1220` (deep navy) | `#070B14` | Sidebar, top of driver app |
| `--bg` | `#F6F7F9` | `#0C111B` | App background |
| `--surface` | `#FFFFFF` | `#121826` | Cards, tables |
| `--border` | `#E4E7EC` | `#232B3B` | 1px hairlines |
| `--text` / `--text-muted` | `#0F172A` / `#5B6474` | `#E6E9EF` / `#8A93A5` | |
| `--primary` | `#4F46E5` (indigo) | `#6366F1` | Primary actions, focus ring |
| `--success` | `#059669` (emerald) | `#10B981` | Delivered, scan OK |
| `--warning` | `#D97706` (amber) | `#F59E0B` | Pending, attention |
| `--danger` | `#DC2626` | `#EF4444` | Errors, failed, shortage |
| `--info` | `#0284C7` | `#38BDF8` | In transit, informational |

- **Type:** Geist (Latin, chosen over Inter during Phase 1 for a more distinctive feel) + IBM Plex Sans Arabic, both free and self-hosted via `next/font`; `font-variant-numeric: tabular-nums` on all money and counts. Scale 12 / 13 / 14 (body) / 16 / 20 / 24 / 30.
- **Radius:** 6 (inputs), 10 (cards), 14 (modals). **Spacing:** 4-pt grid.
- **Shadows:** 2 levels only (resting card, raised overlay), low-opacity, navy-tinted.
- **Icons:** Lucide (consistent 1.5 stroke).
- **Subtle gradient:** only on the sidebar brand area and dashboard hero metrics.

### Status language (consistent everywhere, never colour alone)

Each status badge = colour + icon + label. E.g. `● Delivered` emerald + check; `◐ Out for delivery` indigo + truck; `◌ Pending pickup` amber + clock; `✕ Cancelled` red + x; `↩ Returning` slate + undo. Custody and financial states use outlined badges so they're visually distinct from lifecycle badges.

### Motion

- Motion (Framer Motion) for page fades (150 ms), sidebar collapse (200 ms spring), modal/drawer (scale/slide 180 ms), dropdowns, tab underline, toast stack, dashboard count-up, chart entrance.
- **Scan screens & large tables:** no layout animation; only an instant colour flash + tone on each scan.
- `prefers-reduced-motion` → all transitions become instant.

### RTL & accessibility

- Logical properties only (`ms-`, `pe-`, `start-`), icons with direction (arrows, chevrons) mirrored in RTL.
- WCAG AA contrast on all text; visible focus ring; full keyboard navigation; semantic HTML; aria-live region announces scan results.

## 2. Shared building blocks (one implementation, many roles)

| Component | Used by |
|---|---|
| `AppShell` (sidebar + topbar, collapsible, role-aware nav) | Admin, warehouse, accountant |
| `MobileShell` (bottom nav) | Driver, merchant on phone |
| `DataTable` (server pagination, sort, filters, column visibility, bulk select, row actions, export, skeleton/empty/error states, card layout on mobile) | Every list screen |
| `ScanStation` (autofocus input, progress, recent scans, missing/unexpected panels, sounds) | Pickup, warehouse receive, dispatch load, return receive, merchant return |
| `OrderTimeline` | Admin, merchant portal, driver |
| `MoneyDisplay` / `MoneyInput` (currency-aware, decimal-safe) | Everywhere |
| `StatusBadge` (3 dimensions) | Everywhere |
| `WhatsAppButton` (link + copy + logs "initiated") | Admin, warehouse, driver |
| `StatementView` (+ PDF/Excel) | Accountant, merchant portal |
| `ConfirmDialog` with typed reason | Every irreversible/financial action |

## 3. Screen inventory

### Admin / Operations
| Screen | Purpose |
|---|---|
| Login | Phone/email + password; locale switch |
| Main dashboard | KPIs (in warehouse, out for delivery, delivered today, cancelled, pending returns, advances payable, driver cash pending, discrepancies, success rate), trends, attention list |
| Orders (all) | Master table, all filters, bulk actions, export |
| Quick-add order | Keyboard-first entry: merchant sticky, Enter to save & next, fee auto-resolved, duplicate check inline |
| Bulk import | Upload CSV/XLSX → column mapping → row-level validation preview → commit |
| Order details | 3-dimension status header, timeline, attempts, finance links, WhatsApp, attachments |
| Pickup batches | Create/assign, progress, close with missing review |
| Dispatch | Pick driver → filter by zone/merchant → select → loading scan → print manifest |
| Delivery monitoring | Live board per driver: assigned / delivered / failed / cash held |
| Returns | Return pipeline by stage, missing-return alerts, merchant handover batches |
| Merchants / Merchant details | Profile, fee rules, return policy, orders, balance, statement |
| Drivers / Driver details | Profile, zones, performance, cash held, settlement history |
| Employees | Users & roles, activate/deactivate, reset password |
| Roles & permissions | Read-only matrix view (v1) |
| Delivery fee settings | Global default, zone and merchant rules with effective dates |
| General settings | Company info, currencies, exchange rate, templates, attempt limits |
| Audit log | Filterable, exportable |
| Reports | Operational + financial (see Phase 7) |

### Accounting
| Screen | Purpose |
|---|---|
| Accounting dashboard | Payables per merchant, driver cash held, shortages, open adjustments, integrity checks |
| Merchant advances | Calculate → review items & offsets → approve → record payment(s) |
| Adjustments | Approval queue, history |
| Driver settlements | Open session → verify → enter cash per currency → confirm → print |
| Merchant statements | Range, currency, PDF/Excel |
| Financial transactions | Journal browser with reversal action |

### Warehouse (desktop/tablet, scanner-first)
Warehouse overview · Scan receiving · Scan dispatch (loading) · Return receiving · Merchant return handover · Batch details · Missing packages queue

### Driver (mobile-first, bottom nav: Today · Orders · Returns · Cash)
Today summary · Assigned orders (cards, grouped by zone, swipe-free large buttons) · Order details with Call / Maps / WhatsApp · Delivery action sheets (Delivered / Attempted / Postponed / Return) · Returns I hold · My settlements

### Merchant portal
Dashboard · My orders (+ timeline) · Create order ❓ · Financial statements · Advance history · Returns · Profile
