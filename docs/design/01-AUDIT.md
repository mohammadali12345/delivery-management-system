# Design Audit — Relay (Delivery Management System)

Status: Phase 1 of the premium design programme · branch `redesign/premium` · restore point `checkpoint/pre-premium-design` (and `checkpoint/pre-redesign` on `main`).

Method: source inspection of every route, shell and component; token and class-usage measurement across `src/`; contrast computed from the token values (WCAG 2.x formula). Rendered inspection of signed-in screens is pending the owner's sign-in (see §8).

---

## 1. Architecture (what the redesign must work within)

| Area | Current |
|---|---|
| Framework | Next.js 16 (app router, route groups), React 19, server components by default |
| Styling | Tailwind 4, tokens as CSS variables mapped through `@theme inline` in `src/app/globals.css` (345 lines) |
| Primitives | Radix UI (dialogs, menus, popovers, tabs), `class-variance-authority` variants, `tailwind-merge` |
| Motion | `motion` 14.7 (already installed) — used in 13 files; CSS keyframes for overlays, sheets, shimmer |
| Charts | Recharts 3.10 |
| Icons | lucide-react (stroke icons) |
| Feedback | sonner (toasts) |
| Theme | next-themes, `.dark` class |
| Fonts | Geist, Geist Mono, IBM Plex Sans Arabic (Arabic fallback); `dir="ltr"`, `rtl-flip` utility used in 16 files |

No new dependency is required for any concept proposed in `02-CREATIVE-DIRECTION.md`. WebGL / Three.js / Canvas are **not** justified for this product (see that document §6).

## 2. Surface inventory

49 routes across five shells:

| Shell | Routes | Users | Character |
|---|---|---|---|
| Staff app `(app)` — dark sidebar + header | 37 | admin, ops, data entry, pickup, warehouse, accountant | dense desktop work |
| Driver app `/driver` — mobile, bottom nav | 5 | drivers | one-hand, outdoors, poor network |
| Merchant portal `/portal` | 5 | merchants | occasional, trust-building |
| Print `(print)` — dispatch manifest | 1 | ops | paper |
| Auth `(auth)` — split hero login | 1 | everyone | first impression |
| Design preview `(app-v2)` | 4 | — | uncommitted direction "Manifest" |

Workflow-critical screens (in order of daily use): scanning workspaces (pickup, receive, dispatch, returns), orders list/detail, dispatch, driver run, settlements, dashboard.

## 3. Strengths worth preserving

1. **Token architecture is right.** Every colour goes through a CSS variable and `@theme`; only 8 `dark:` overrides exist in the whole codebase, so themes are switched centrally. The redesign should replace token *values* and extend the set, not change the mechanism.
2. **Accessible primitives.** Radix handles focus traps, keyboard menus and `aria` for overlays; a global `:focus-visible` ring exists; `prefers-reduced-motion` is honoured.
3. **Operational UX that already works:** an offline-tolerant scan queue with retries and sound, keyboard-first scanning, mobile card mode in `DataTable`, bulk-selection bar, column toggles, URL-driven filters.
4. **Numerics:** `.tabular` figures, currency component that never merges USD and LBP.
5. **RTL foundations** (`rtl-flip`, logical `ms-/me-/start/end` utilities, Arabic font) — important for Lebanon.
6. **Driver app is a separate mobile shell** rather than a squeezed desktop.

## 4. Weaknesses (measured)

### 4.1 No type scale
- **20 distinct arbitrary font sizes** in components: 12px (127 uses), 12.5px (119), 13px (96), 11.5px (57), 13.5px (29), 14px, 11px, 20px, 18px, 10.5px, 15px, 22px, 26px, 24px, 16px, 19px, 10px, 40px, 34px, 28px.
- **Zero** uses of a named scale. Half-pixel steps (12 / 12.5 / 13 / 13.5) are visually indistinguishable and exist because there is no rule, not because of intent.
- Line-heights and tracking are set ad hoc per element.

### 4.2 Radius and elevation are improvised
- `rounded-md` 61, `rounded-full` 57, `rounded-lg` 37, `rounded-xl` 34, plus six arbitrary radii (`[10px]`, `[9px]`, `[8px]`, `[4px]`, `[3px]`, `[2px]`).
- Four shadows, all generic "drop" shadows; no concept of surface level, inner highlight, or how light falls. Cards, popovers and dialogs differ by blur size only.

### 4.3 Generic identity
- Primary `#4f46e5` is Tailwind's default `indigo-600`; dark mode `#6d6af5` is its lighter sibling. With a navy sidebar and white cards, the app reads as a template admin.
- The login page's hero (dark gradient, glow, headline, three feature bullets) is the most recognisable SaaS-template pattern in the product.
- No brand motif connected to the business (packages, routes, custody, cash).

### 4.4 Colour semantics collide
- The chart palette **is** the status palette: `--chart-2` = success green, `--chart-3` = warning amber, `--chart-4` = danger red. A "delivered" series and a "problem" status share colour meaning. Not colour-blind validated.
- Status hues are close to each other for deuteranopes (green `#059669` vs amber `#d97706`), and many status chips rely on colour + text but some indicators (dots, bars) use colour alone.

### 4.5 Contrast failures (WCAG AA needs 4.5:1 for small text)
| Pair | Ratio | Verdict |
|---|---|---|
| `--text-subtle` #8b93a3 on `--bg` #f4f5f8 | **2.83** | fails — used for hints at 11–12px |
| `--text-subtle` on white surface | **3.09** | fails for small text |
| v2 preview `--text-subtle` #8a8d94 on white | ≈3.3 | fails (the preview inherits the problem) |
| `--text-muted` #5a6374 on `--bg` | 5.55 | passes |
| dark `--text-subtle` #6d7789 on surface | 4.05 | fails for small text |
| nav-muted on nav | 4.41 | borderline fail |

### 4.6 Hard-coded colours bypass theming
Hex values inside `.tsx` (`#0d1424`, `#a5a3ff`, `#8b89ff`, `#a7f3d0`, `#065f46`, `#fbbf24`, `#f59e0b`, `#ef4444`, …) — mostly charts and the login hero. These do not switch with dark mode or a brand change.

### 4.7 Dashboard hierarchy
The v1 dashboard is a wall of equally weighted stat cards (icon chip + number + hint). Nothing tells the operator what needs action first; "where are the packages now" is spread over several cards; few charts. (The v2 preview fixed the structure — pipeline, deltas, charts — but not the identity; see §6.)

### 4.8 Motion without a system
Durations 120 / 140 / 160 / 180 / 200 / 240 ms and three different easings appear across CSS keyframes and motion components. No tokens, no rule about which interactions animate. `CountUp` animates every KPI on every navigation, which slows reading on repeat visits.

### 4.9 Density and rhythm
Padding steps (`p-3`, `p-3.5`, `p-4`, `px-4 py-3`, `p-5`) vary between visually identical cards. Page gutters differ between shells. Table row heights are not defined as density modes.

### 4.10 Two design languages now coexist
The `.v2` preview introduced a second token set scoped by class. Useful for comparison; must converge into one system before roll-out.

### 4.11 Smaller issues
- Only 54 `aria-label`s across the codebase — icon-only buttons in tables and toolbars need a pass.
- Hit targets: `icon-sm` buttons are 32px; fine for mouse, too small for the driver app and warehouse touch screens.
- Driver app header reuses the staff navy (`bg-nav`) — a desktop identity on a phone in sunlight.
- Empty states are text + icon only; no guidance toward the next action in several lists.
- Print manifest shares no typographic identity with the app.

## 5. Risks to manage during redesign

- Scanning screens are timing-sensitive: no animation may delay feedback (< 100 ms to visible result).
- Accountants work with long tables for hours: avoid glow, low-contrast greys and decorative gradients there.
- Drivers use phones outdoors: light theme must be high-contrast; dark theme must not be the default.
- Arabic names and addresses appear in data: every typeface choice must have a real Arabic companion.

## 6. Assessment of the existing v2 preview ("Manifest")

Keeps: pipeline-first dashboard, deltas with comparison period, validated chart palette, legends with values, USD/LBP never summed, label-like monospace codes, stage tracker in tables, large scan console.

Falls short of the brief: accent is a mid blue (close to the SKY CARGO reference and to Linear/Stripe); no lighting or depth model; no motion system; same arbitrary type sizes; subtle-text contrast still fails; no distinctive navigation.

## 7. Opportunities

1. A brand motif drawn from the business itself — the **route** and the **waybill** — instead of decorative gradients.
2. One typeface superfamily that covers Latin, Arabic and monospace.
3. A real type scale (8–9 steps), spacing scale, radius scale and a three-level surface/lighting model.
4. Separate the four colour jobs: brand accent, status, chart series, currency identity.
5. Motion tokens with a short list of "what animates" — navigation indicator, drawers, state changes, scan result — and nothing else.
6. Density modes for tables (comfortable / compact) instead of per-page sizes.
7. Purpose-built shells per user: operations desktop, warehouse touch station, driver phone, merchant portal.

## 8. Rendered inspection — pending

The dev server is running (`http://localhost:3000`). Every staff screen requires sign-in, which the owner must do in the browser pane; the agent does not use the development password. Once signed in, Phase 1 is completed with screenshots of: dashboard, orders list, order detail, receive workspace, dispatch, settlements, driver app (375px), portal — light and dark, desktop / tablet / mobile — and this section is replaced by the screenshot gallery and findings.
