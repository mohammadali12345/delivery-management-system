# Waybill — Component Library

Code: `src/components/v2/`. Server-safe unless marked *client*. All components read tokens from `03-TOKENS.md`; none carries hard-coded colours except validated data-viz roles via CSS variables.

## Shell — `shell.tsx` *(client)*
- **Sidebar (≥ 1024 px):** 248 px on the paper canvas. Brand mark (two stations joined by a dotted route), product and company name.
- **Route navigation (signature):** each group has a vertical rail; every screen is a station. The active station (petrol dot with soft ring) and the active item's lit card **travel** between items with a spring (`layoutId`). Items not yet redesigned show a `v1` tag and open the current design.
- **Mobile (< 1024 px):** the header's menu button opens a left sheet with the same navigation (`anim-sheet`, 240 ms), scrim with 2 px blur; closes on navigation.
- Footer: preview marker, "Back to current design".
- States: hover (ink text, station border darkens), active (lit card + station), focus (petrol outline).

## Page scaffolding — `ui.tsx`
| Component | Anatomy | Notes |
|---|---|---|
| `Page` | max 1440, gutters 16/24/40 | |
| `PageTitle` | eyebrow · title (h2 → h1) · subtitle (≤ 70ch) · actions | actions wrap below on mobile |
| `Panel` | `wb-card`; header (eyebrow, title, description, action) + body | `bodyClassName="px-0"` for edge-to-edge tables |
| `Empty` | dashed icon ring, title, guidance | an invitation, not an apology |

## Numbers and money
| Component | Behaviour |
|---|---|
| `StatStrip` | figures in one card split by hairlines: sentence-case label, h2/h1 figure (`Num` counts up once), delta + note; optional sparkline only when the series has data; `tone` warn/bad colours the figure; `href` makes a cell a link. Replaces `MetricTile`. |
| `Delta` | ↑/↓ + signed % in good/bad text (direction-aware via `goodWhenUp`) + "vs previous 30 days" (wraps as a unit). Shows "No earlier period to compare" instead of a fake 0 %. |
| `Num` *(client)* | tabular count-up 700 ms, once per id per tab; static under reduced motion. |
| `Money` | `USD 42.00` — mono currency code + tabular amount; negative in critical ink. Sizes sm / md / lg. Text-only contexts use `fmtMoney()`; lists use `usdFirst()` (`format.ts`). Formatting comes from `formatMoney` (no calculation). |

## State
| Component | Behaviour |
|---|---|
| `Stamp` | uppercase 11 px label with icon, tinted, 1 px current-colour frame (like a rubber stamp). Tones: neutral, accent, good, warn, bad, info. `animate` = 140 ms stamp-in. Maps from the existing status metadata via `TONE_FROM_V1`, so labels and icons stay identical to the rest of the app. |
| `WaybillCode` *(client)* | tracking code as a label strip (mono, framed); copy button with check confirmation. Sizes sm / md / lg. |

## The route family (signature) — `ui.tsx`, `shipment.tsx`
| Component | Where | Behaviour |
|---|---|---|
| `RoutePipeline` | Dashboard | five stations on one route line (petrol ordinal ramp, draws in 320 ms); count (h1), share %, hint per station; each station links to its view; "Needs a decision" exception chips below. Mobile: 2-column grid, line hidden. |
| `StageTrack` | Shipments table | the same route in miniature: 5 dots + connectors; current station petrol with ring, delivered green, missing red, returns orange; status text below. |
| `Journey` | Order details | five stations with the time each was reached (from the order's own timestamps) and a note at the current one (holder, dispatch run, attempts, collected amount, return stage). Horizontal on desktop, vertical on mobile. Future segments dashed. |
| `RouteTimeline` | Order details | vertical rail, newest first; tone dot per event (accent, good, warn, bad, neutral); relative + absolute time and actor. Used for custody history, attempts and order history. |
| `PersonChip` | everywhere | initials disc + name + role. |

## Navigation controls — `motion.tsx` *(client)*
| Component | Behaviour |
|---|---|
| `LinkTabs variant="underline"` | URL-driven tabs with live counts; the ink underline slides between tabs (spring). `alert` makes a non-zero count red. Horizontal scroll on narrow screens. |
| `LinkTabs variant="pill"` | segmented control; the lit pill slides between options. Used for period and grouping. |
| `Reveal` | plain section wrapper (kept for call sites); the page has one entrance, in `template.tsx`. |

## Loading, empty, error
`Skeleton`, `PanelSkeleton`, `StatsSkeleton`, `TitleSkeleton`, `TableSkeleton` (ui.tsx) build each screen's `loading.tsx` in its own shape; `Empty` for empty states; `preview/error.tsx` for failures (retry + way back to the current design).

## Warehouse — `start-receipt.tsx` *(client)*
`StartReceiptV2`: same server action and rules as `StartReceipt`; full-width batch rows grouped by pickup employee (code never truncated, singular/plural counts), Select all / Clear, sticky bar with the selection total and the two actions.

## Charts — `charts.tsx` *(client, Recharts)*
`VolumeChart` (main chart: delivered in petrol with a soft area, received as a neutral dashed reference), `PerformanceChart` (stacked delivered / failed bars, success rate in tooltip), `CodChart` (one currency at a time, USD/LBP toggle), `Spark`, `Legend`. Mono axis labels, lit tooltip (`--shadow-lg`), legends with totals.

## Reused existing components (re-skinned by tokens, behaviour unchanged)
`DataTable` (+ `.wb-table` skin: uppercase eyebrow headers, 44 px rows, petrol-tinted hover), `SearchInput`, `FilterSelect`, `ColumnToggle`, `SelectionProvider` / `BulkBar` / `OrderBulkActions`, `Header`, `Button`, order actions (`OrderActions`, `CancelActions`, `CorrectDeliveryAction`, `MissingActions`), `WhatsAppButton`, `StartReceipt`, scan queue (`useScanQueue`).

## States checklist (applies to every interactive component)
| State | Treatment |
|---|---|
| hover | border to `--border-strong`, shadow to md (cards); ink text (links, nav) |
| focus-visible | 2 px petrol outline, 2 px offset |
| active / pressed | 1 px translate down |
| selected | lit surface + travelling indicator (nav, tabs, segmented) |
| disabled | 50 % opacity, no pointer events (existing `Button`) |
| loading | spinner in button (existing), skeleton shimmer for panels |
| error | critical stamp / alert strip with left rule and guidance |
| success | good stamp; copy → check icon 1.2 s |

## Motion — what animates (and nothing else)
1. Navigation station + active card (spring).
2. Tab underline and segmented pill (spring).
3. One page entrance (180 ms fade, 4 px rise).
4. Route draw-in (320 ms).
5. Headline numbers count up once per session.
6. Stamp-in on the lifecycle state (140 ms).
7. Hover / press feedback (80–140 ms).
Never animated: table data changes, scan results (instant), form validation, anything under reduced motion.
