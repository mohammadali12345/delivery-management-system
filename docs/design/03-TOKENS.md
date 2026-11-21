# Waybill — Design Tokens

Source of truth: `src/app/globals.css`, block **"Waybill" design system**. Tokens are CSS custom properties scoped to `.v2` (the preview shell adds `v2` to `<html>` so portalled menus and dialogs inherit them). Light values are defined on `.v2`; dark overrides on `.dark .v2, .v2.dark`.

Shared components keep consuming the same names as before (`bg-surface`, `text-muted`, `bg-primary`, `border-border` …). Waybill changes **values**, so reused components (data table, filters, buttons, dialogs, header) adopt the new look without code changes.

## 1. Colour

### Planes and ink
| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#f3f2ee` paper | `#111213` | page canvas |
| `--surface` | `#fffefb` | `#17181a` | cards, tables, inputs |
| `--surface-2` | `#f9f8f4` | `#1b1c1f` | table headers, wells, footers |
| `--surface-3` | `#efeee8` | `#232428` | hover fills, tracks, segmented background |
| `--border` | `#e4e2da` | `#2a2b2f` | hairlines |
| `--border-strong` | `#d2cfc4` | `#3a3b40` | hover borders, rails, label frames |
| `--text` | `#15171a` | `#ecebe6` | primary ink |
| `--text-muted` | `#4a4944` | `#b4b3ad` | supporting text |
| `--text-subtle` | `#6b6a64` (4.8:1 on paper) | `#8f9196` (5.6:1) | captions, eyebrows, metadata |

### Accent — petrol
| Token | Light | Dark |
|---|---|---|
| `--primary` | `#0b6e79` (6.0:1 on white) | `#4fb3bd` (7.2:1 on surface) |
| `--primary-hover` | `#095c65` | `#6cc3cb` |
| `--primary-fg` | `#ffffff` | `#0b1a1c` |
| `--primary-soft` / `-soft-fg` | `#e2eff0` / `#074f57` | 14% petrol / `#8fd3d9` |
| `--ring` | petrol 28% | petrol 40% |

Petrol marks: primary buttons, links on hover, focus, the active navigation station, the current station on a route. It is never used for status.

### Status (reserved — never chart series, never accent)
| Role | Mark (`--status-*`) light / dark | Text (`--*-fg`) light | Soft (`--*-soft`) light |
|---|---|---|---|
| good | `#1f9d55` / `#3fb27a` | `#17663a` | `#e5f1e9` |
| warning | `#e6a10c` / `#e0a33e` | `#8a4f04` | `#fbf0dc` |
| serious | `#e07a45` / `#e07a45` | (uses warning text) | — |
| critical | `#d03b3b` / `#e5675d` | `#a12a21` | `#fbe9e7` |
| info | `#3a63a8` / `#6f9be0` | `#2b4f8c` | `#e8eef8` |

Status always ships with an icon and a label (`Stamp`), never colour alone.

### Data visualisation
- Categorical `--series-1…8` — the colour-blind-validated palette (blue, orange, aqua, yellow, pink, green, violet, red), separate light and dark steps. Assigned in fixed order by entity, never cycled.
- Ordinal route ramp `--stage-1…5` — single petrol hue, light → dark for early → late stations (dark mode: dark → light).
- `--chart-grid`, `--chart-axis` — recessive structure; `--chart-ink` — the neutral reference series next to the petrol accent (one accent per chart).
- Rules: one y-axis per chart; 2 px lines; legend with values for ≥ 2 series; tooltip on every chart; USD and LBP never on the same axis or summed.

### Money identity
USD and LBP are distinguished **typographically** (`Money` component: monospace currency code chip + tabular amount), never by colour, so currency can't be mistaken for status.

## 2. Typography

| Family | Token | Use |
|---|---|---|
| IBM Plex Sans | `--font-plex` | interface |
| IBM Plex Sans Arabic | `--font-arabic` | Arabic names and addresses (same design family, matching metrics) |
| IBM Plex Mono | `--font-plex-mono` | tracking codes, barcodes, currency codes, chart axes |

Loaded with `next/font` (self-hosted, `display: swap`, `preload: false` — only Waybill screens download them).

### Scale (Tailwind utilities `text-*`)
| Utility | Size / line | Use |
|---|---|---|
| `text-cap` | 11 / 16 | eyebrows, captions, timestamps |
| `text-meta` | 12 / 18 | secondary lines, legends, chips |
| `text-body` | 13 / 20 | default dense UI text, tables |
| `text-ui` | 14 / 20 | panel titles, emphasised values |
| `text-lead` | 16 / 24 | section headlines |
| `text-h3` | 20 / 26 | large labels |
| `text-h2` | 24 / 30 | page title (mobile), money hero |
| `text-h1` | 32 / 36 | page title, headline metrics |
| `text-display` | 44 / 46 | reserved (wall displays) |

Helpers: `.wb-eyebrow` (11 px, 600, +0.08em, uppercase — table headers only), `.wb-num` (tabular figures, no tracking), `.wb-fig` (tabular, −0.025em — only at 20 px and up), `.wb-code` (mono, +0.04em). Labels are sentence case; uppercase is reserved for stamps, table headers and the scan result.

The scale names are registered with tailwind-merge in `src/lib/utils.ts`, so `cn("text-h2", "text-muted")` keeps both.

## 3. Space and layout
- 4 px base grid (Tailwind spacing). Card padding 16 px mobile / 20 px desktop; section gap 20 px; page gutters 16 / 24 / 40 px.
- Page max width 1440 px (`Page`).
- Breakpoints: Tailwind defaults — `sm` 640, `md` 768, `lg` 1024 (sidebar appears), `xl` 1280 (multi-column dashboards).

## 4. Radius
| Token | Value | Use |
|---|---|---|
| `--r-xs` | 4 | stamps, label strips, chips |
| `--r-sm` | 6 | segmented items |
| `--r-md` | 8 | buttons, inputs, nav items, wells |
| `--r-lg` | 12 | cards, tables |
| `--r-xl` | 16 | sheets, large dialogs |

## 5. Light and elevation
Light falls from above. Every raised surface combines an **inner top highlight** with a **two-layer warm shadow** (contact + ambient). Dark mode replaces shadows' role with a faint top-down tonal gradient (`--lit`).

| Token | Composition |
|---|---|
| `--highlight` | `inset 0 1px 0` white 85% (dark: 4.5%) |
| `--lit` | top 64–96 px gradient on surfaces |
| `--shadow-xs` | 1 px contact |
| `--shadow-sm` | contact + 5 px soft (cards at rest) |
| `--shadow-md` | contact + 28 px ambient (raised / hover) |
| `--shadow-lg` | 6 px + 60 px ambient (popovers, dialogs, tooltips) |
| canvas | radial light from the top of the page (`.wb-canvas`) |

Classes: `.wb-card` (surface + lit + border + highlight + sm), `.wb-raised` (md), `.wb-well` (recessed), `.wb-interactive` (hover lift to md, 1 px press).

## 6. Motion
| Token | Value | Use |
|---|---|---|
| `--dur-instant` | 80 ms | row hover, colour changes |
| `--dur-quick` | 140 ms | stamps, presses, chips |
| `--dur-standard` | 220 ms | page transition, popovers |
| `--dur-deliberate` | 320 ms | route draw-in, section reveal |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | default |
| spring | stiffness 480–520, damping 38–40, mass 0.7 | navigation station, tab indicators |

Rules: transform and opacity only; reveals on first load only (≤ 6 staggered sections, 40 ms apart); numbers count up once per session per metric; scanning feedback is never delayed by animation; `prefers-reduced-motion` turns every animation off (CSS global rule + `useReducedMotion` in components).

## 7. Accessibility
- Text tokens meet WCAG AA (≥ 4.5:1) against their planes in both themes; `--text-subtle` was raised from 2.8:1 to 4.8:1.
- Focus: 2 px petrol outline, 2 px offset (global `:focus-visible`).
- Status = icon + label + colour. Charts = legend + tooltip + values in text.
- Touch targets ≥ 36 px in the shell; driver and warehouse shells will use ≥ 48 px.
