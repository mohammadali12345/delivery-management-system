# Waybill — Unslop polish audit

Audit run with the Unslop skill (Damir Sokolovsky, @heydamir, CC BY 4.0) in **polish mode**. Date: 21 Nov 2026. Branch `redesign/premium`. Nothing was changed.

Inspected in the browser with real data: `/preview`, `/preview/orders`, `/preview/orders/[id]`, `/preview/warehouse` and the current `/accounting`.
- Desktop 1440 × 900 and phone 375 × 812, in light mode.
- Dark mode on the dashboard and order details.

The receiving scan console (`/preview/warehouse/receive/[id]`) couldn't be rendered, because no receipt is open. It was reviewed in code only.

## Verdict

**Light slop.** There are no purple gradients, glows, emoji, hype copy or looping animation. What's left:
- leftover template habits: three-tier panel headers, uppercase eyebrows, sparklines in every tile, equal-width grids;
- some UX gaps: blank loading, repeated status, cramped warehouse cards, inconsistent currency format.

The direction stays. Polish only.

## Direction (kept from Waybill)
- **Product:** tracks every package and every dollar from merchant pickup to doorstep and cash settlement, for the ops, warehouse, driver and accounting staff of a delivery company.
- **Character:** exact, unhurried, accountable.
- **World:** waybills, shipping labels, rubber stamps and route sheets. Paper and ink under warehouse light.
- **Moments:** the route pipeline on the dashboard and the journey on an order.
- **Signature:** the route line with its stations.

## Scores

| Screen | Score | Strongest | Weakest |
|---|---|---|---|
| Dashboard | 80 | Route pipeline, driver board, separate USD and LBP | Three charts of similar weight; a sparkline in every tile; long on phone |
| Shipments | 82 | Mini route per row, holder chip, view tabs with counts | Blank 3–6 s while loading; mixed currency format; long search placeholder |
| Order details | 76 | Journey with real timestamps; reused actions | The same state shown 4 times; two timelines with the same events; cramped custody cells |
| Warehouse | 68 | Clear task order, recent receipts table | Batch cards too narrow (codes wrap, names cut, "1 packages"); 6 tiles push the work below the fold on phone |
| Accounting (current design) | 55 | Honest copy, reconciliation checks | Template look: icon tiles on every card, five zero tiles leading, link cards with arrows, `74,450,000 LBP` next to `$49,118.79` |

## Findings by priority

### P1 — fix first (UX and trust)
1. **Blank page while loading** (Shipments, Order details, Warehouse):
   - The content area stays empty for 3–6 s on the old cool grey (`#f4f5f8`), then the paper colour appears.
   - Cause: no `loading.tsx` in `(app-v2)`, and the `v2` class is added to `<html>` on the client.
   - Fix: skeletons in the Waybill style (panel outlines, table rows), and set `v2` on the server.
2. **Order details repeats one fact:**
   - "In warehouse" appears in the header stamp, the Lifecycle stamp, the Custody stamp and the custody panel.
   - Custody history and the side History timeline list the same three events.
   - Fix:
     - keep the header stamp;
     - in the summary strip, show only states that add information (merchant finance, COD), plus lifecycle or custody only when they differ;
     - make the side timeline show only events that aren't custody moves.
3. **Warehouse batch cards (desktop):**
   - Cards are about 230 px wide, so `PK-20261028-` wraps, merchant names truncate and the date wraps.
   - The text reads "1 packages".
   - Fix: switch to rows like the phone layout (checkbox, code, merchant, closed time, count), and make "package" singular when the count is 1.
4. **One money format:**
   - Shipments shows `[USD] 60.00` with `fee $5.00`.
   - The driver board flips USD and LBP order between rows (Elie, Rabih).
   - Fix: use `Money` everywhere, always in the order USD then LBP.
5. **Three-tier panel headers:**
   - Eyebrow, title and description on every panel. Order details has `RECIPIENT` above "Delivery details" above a `RECIPIENT` field.
   - Fix: drop the eyebrow where it repeats the title, and keep descriptions only where they explain a rule.

### P2 — polish
6. **Dashboard chart hierarchy:** Volume, Performance and COD charts are all large. Fix:
   - make Volume the main chart;
   - turn Performance into a compact strip under it (success rate per day);
   - keep COD at reduced height.
7. **Volume chart colour:** received in neutral ink and delivered in petrol, so one series leads. Today it's blue and aqua.
8. **Metric tiles:**
   - The Failed attempts sparkline is a flat red line at zero, which reads as an alarm.
   - Fix: neutral sparkline colour, and no sparkline when the series is empty.
   - See conflict 2.
9. **Phone dashboard:**
   - The route pipeline fills the first screen.
   - Hints truncate ("Registered, still at the me…").
   - "Delivered today" sits alone in an odd grid cell.
   - Fix: compact rows on phones (dot, name, count, share), with no hints.
10. **Phone warehouse:** six tiles fill the first screen. Fix: a 3 × 2 compact tile row, with the incoming batches directly under it.
11. **Shipments:**
    - The search placeholder truncates. Change it to "Search shipments".
    - The view tabs overflow at 1440. Fit them, or add an edge fade.
    - The "With" column is mostly empty. Leave it to the column toggle, hidden by default on screens under 1280 px.
12. **Off-scale type:** about 20 one-off sizes (12.5, 11.5, 10, 13, 26, 40 px) in `scan-console`, `shell`, `shipment`, `ui` and the warehouse page. Fix: map them to the 9-step scale.
13. **Negative tracking on small text:** `.wb-num` uses −0.02em at 12–13 px. Fix: 0 below 20 px, keeping tight tracking for h1 and display figures.
14. **Raw audit codes:** `order.create` is shown as is. Fix: a readable label with the code in mono as secondary text.
15. **Weight:** 37 uses of `font-semibold`. Fix: keep 600 for page titles and key figures, and use 500 for panel titles and table emphasis. The scan result uses `font-bold`, which should become 600.

### P3 — later
16. **Accounting:** full Waybill pass when its module comes up:
    - money with `Money` chips;
    - zero tiles collapsed into one quiet line;
    - icon tiles removed;
    - link cards become a quiet list.
17. **Motion:**
    - Today there's a page fade plus up to six staggered reveals.
    - Fix: keep the page fade and reveal only the first block.

## Where Unslop conflicts with Waybill

| Unslop says | Waybill does | Recommendation |
|---|---|---|
| No uppercase tracked labels | Stamps, table headers and panel eyebrows are uppercase | Keep uppercase on **Stamps** (they're the rubber-stamp signature) and **table headers** (scanning columns). Move panel eyebrows to sentence case or remove them (P1-5). |
| No sparklines in stat cards | Dashboard tiles have trend sparklines | Keep them for Received and Delivered (a real trend for operators). Remove them where there's no series or it's flat (P2-8). |
| Status colours "toned down" | Status colours are reserved and fully saturated | Keep. Warehouse and drivers need them at a glance, and each one always has an icon and a label. |
| One accent per chart | Performance uses green and red | Keep green and red for delivered versus failed, since those are states. Apply one accent to Volume (P2-7). |
| No springs | The navigation station and tab underline use a damped spring | Keep. Stiffness 480–520 with damping 38–40 doesn't visibly overshoot. Check again after the changes. |
| Signature in one place | The route line appears on the dashboard, in table rows and on order details | Keep. Each place shows an actual route, so it's the same object, not decoration. |
| Weights 400–500 | Plex at 600 for titles | Partly: 600 for page titles and key figures, 500 elsewhere (P2-15). |
| Count-up numbers are borderline | Headline numbers count up once per session | Keep. It runs once, is short and switches off under reduced motion. |
