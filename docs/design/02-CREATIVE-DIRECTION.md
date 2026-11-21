# Creative Direction — three concepts and a recommendation

Status: Phase 2 · awaiting the owner's choice. No application code has been changed for these concepts.

## The product, in one paragraph

Relay moves parcels **and cash** for Lebanese merchants. Every screen answers one of two questions: *where is the package right now, and who is accountable for it?* and *where is the money, in which currency, and who owes it?* The users are warehouse staff scanning at speed, dispatchers juggling drivers, accountants reconciling USD and LBP for hours, drivers on phones in the street, and merchants who need to trust the numbers. Names and addresses are often Arabic.

A distinctive identity should come from **that** — custody, routes, waybills, cash — not from gradients or a borrowed SaaS look.

---

## Concept A — "Manifest" (evolve the current preview)

**Idea:** a quiet, editorial operations tool. Warm paper neutrals, near-black ink, one signal-blue accent; colour appears only when it means something.

| | |
|---|---|
| Palette | paper `#f5f5f2`, surface `#ffffff`, ink `#101215`, accent blue `#2f5bea` (5.5:1 on white) |
| Type | Geist + Geist Mono (current) |
| Depth | flat; hairline borders; one soft shadow on the canvas |
| Navigation | light sidebar, inset rounded canvas |
| Motion | minimal: fades only |

**Strengths:** lowest risk; already built and passing all checks; very readable for long sessions.
**Weaknesses:** the blue accent sits close to the SKY CARGO reference and to Linear / Stripe; "flat and calm" is the genre default in 2026, so it is tasteful but **not recognisable**; Geist has no Arabic companion (Arabic falls back to Plex, mismatched metrics).
**Verdict:** a good baseline, not a premium identity.

---

## Concept B — "Waybill" ★ recommended

**Idea:** the interface is built from the objects of the trade — the **waybill** (printed label, monospace codes, stamped states) and the **route** (a line with stations that a package travels along). Paper-and-ink in daylight, a warm "night shift" in dark mode. One petrol accent; cash gets its own neutral identity, never a colour.

| | |
|---|---|
| Palette — light | paper `#f3f2ee`, surface `#fffefb`, raised `#ffffff`, ink `#15171a`, accent **petrol `#0b6e79`** (5.96:1 on white, 5.3:1 on paper), subtle text `#6b6a64` (4.8:1 — fixes the current AA failure) |
| Palette — dark ("night shift") | warm charcoal `#121314` → surfaces `#16181a` / `#1c1e21`, accent `#4fb3bd` (7.2:1), subtle text `#8f9196` (5.6:1) |
| Status | four reserved hues (good / warning / serious / critical), each always shipped with an icon + label; distinct from the petrol accent and from chart series |
| Charts | the colour-blind-validated series palette from the preview (blue, orange, aqua, …), separate from status and from the accent |
| Money | USD and LBP get **typographic** identity (currency chip in mono: `USD`, `LBP` / `ل.ل`), never colour, so they can't be confused with status |
| Type | **IBM Plex Sans + IBM Plex Sans Arabic + IBM Plex Mono** — one superfamily with genuine Arabic and monospace members, designed for industrial / engineering use; 9-step scale (11 · 12 · 13 · 14 · 16 · 20 · 24 · 32 · 44) replacing today's 20 ad-hoc sizes |
| Depth & light | three surface levels. Light falls from above: each raised surface has a 1px inner top highlight and a two-layer ambient shadow (tight contact + wide soft). Dark mode surfaces are lit by a 2–3% top-down tonal gradient instead of shadows. No glass, no glow. |
| Signature motif | **the route line.** The dashboard pipeline is a route with five stations; package and custody timelines are the same route drawn vertically; the sidebar's active indicator is a station marker that travels along a thin rail (spring animation). One motif, used in three places, nowhere decorative. |
| Waybill details | tracking codes set as label strips (mono, letter-spaced, hairline frame); state changes "stamp" in (60 ms scale-in) on the scan console and order detail |
| Navigation | slim light rail + labelled sidebar with the travelling station indicator; command palette (⌘K / Ctrl+K) for "find package / go to screen"; contextual toolbar on table selection |
| Motion | tokens: `instant 80ms`, `quick 140ms`, `standard 220ms`, `deliberate 320ms`; one spring for indicators and drawers; numbers animate only on first load and on live change; everything off under reduced motion; scan feedback never waits for animation |
| Shell per user | ops desktop · **warehouse station** (touch-sized, large type, dark-capable) · **driver phone** (light, high-contrast, 48px targets, bottom actions) · merchant portal (calmer, more white space) · print (same type family, so labels and manifests match the screen) |

**Strengths:** recognisable without decoration; every distinctive element *means* something (route = custody, waybill = identity, stamp = state change); solves Arabic typography properly; fixes the measured contrast failures; works for both the accountant's long session and the warehouse wall.
**Weaknesses:** largest change of the three (new fonts, new tokens, new shell components); IBM Plex is well known, so distinctiveness has to come from the motif and composition, not the font alone; the warm palette must be tuned carefully so it doesn't read as beige.
**Cost:** fonts are free via `next/font` (no new npm dependency); `motion` is already installed.

---

## Concept C — "Night Ops"

**Idea:** a control room. Dark-first graphite, luminous cyan signal accent, dense monospace data, lit edges and live pulses. Light mode exists but is secondary.

| | |
|---|---|
| Palette | graphite `#0d0f12` → `#14171c` / `#1b1f26`, accent **signal cyan `#36c5d6`** (9.2:1), text-subtle `#8a919c` (5.7:1) |
| Type | Geist + JetBrains Mono, heavier use of mono for all figures |
| Depth & light | edge lighting (1px gradient borders), soft accent glow on live elements only, ambient vignette on the canvas |
| Motion | live pulses on in-flight items, ticker-style number changes |

**Strengths:** dramatic, instantly "premium" in screenshots; superb for warehouse screens and a wall-mounted dispatch display; easy to read at a distance.
**Weaknesses:** dark-first is wrong for drivers outdoors and tiring for accountants over long sessions; glow and pulses are the most copied "premium dashboard" look and age fast; a cyan accent close to the "aqua" chart series; light mode tends to become an afterthought.
**Verdict:** right for one surface (a warehouse / dispatch wall display), wrong as the identity of the whole product.

---

## Recommendation

**Concept B — "Waybill"**, keeping the structural wins of the current preview (pipeline-first dashboard, validated chart palette, USD/LBP separation, large scan console) and borrowing one idea from C: the **warehouse station** uses the night-shift dark theme by default, because it serves a touch screen in a warehouse well.

## On advanced techniques (what is and isn't justified)

| Technique | Decision |
|---|---|
| Motion for React (springs, layout, staggered reveals) | **Yes** — already installed; used for the nav indicator, drawers, table row state changes, first-load stagger (≤ 6 items, 30 ms apart), number transitions |
| SVG | **Yes** — route pipeline, custody timeline, sparklines, progress rings in the scan console |
| CSS (layered shadows, inner highlights, tonal gradients, `color-mix`, view transitions) | **Yes** — lighting model and page transitions, GPU-friendly (`transform`/`opacity` only) |
| Command palette | **Yes** — built on existing Radix dialog; no new dependency |
| Canvas | Not now — no data volume that SVG can't handle |
| WebGL / Three.js | **No** — there is no spatial data (no map, no GPS); 3D would be decoration and would cost load time on ordinary office PCs |

## What happens after you choose

Phase 3 — tokens (light + dark), type scale, spacing, radius, lighting, motion, component library with every state, documented in `docs/design/03-TOKENS.md` and `04-COMPONENTS.md`.
Phase 4 — rebuild the three preview screens (dashboard, shipments table, order detail as the workflow page) plus the scan console in the chosen concept.
Phase 5 — rendered QA at desktop / tablet / mobile, light / dark, with screenshots and a fix log (`05-VISUAL-QA.md`).
Phase 6 — present for approval before any other screen changes.
