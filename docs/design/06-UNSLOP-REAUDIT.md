# Waybill — Unslop re-audit after the polish pass

Unslop skill (Damir Sokolovsky, @heydamir, CC BY 4.0), **polish mode**. 21 Nov 2026, branch `redesign/premium`. Compared with `05-UNSLOP-AUDIT.md`.

Rendered in the browser with real data:
- desktop 1440 × 900, tablet 768 × 1024 and phone 375 × 812;
- light mode everywhere, dark mode on dashboard, accounting and warehouse.

Screenshots are in [`screenshots/`](screenshots).

## Scores

| Screen | Before | After | Evidence |
|---|---|---|---|
| Dashboard | 80 | **89** | Volume chart leads (300 px, delivered in petrol, received as a neutral dashed reference). Outcomes and COD charts are compact (168 px). Four figures in one hairline strip; the flat failed-attempts sparkline is gone. The pipeline becomes compact rows on phones. Every list is USD first. |
| Shipments | 82 | **88** | View tabs fit at 1440 and fade at the edge when they scroll. Counts are quiet figures, not pills. Search reads "Search shipments". Merchant and Created columns show from 1024 px, "With" from 1280 px. Fees read `fee USD 5.00`. |
| Order details | 76 | **88** | Lifecycle is stated once (header stamp) and custody once ("Where it is now"). The strip only adds return stage, merchant finance and COD. Custody moves appear only under Custody. The audit log reads "Order created" with the code as secondary text. The barcode no longer breaks. |
| Warehouse | 68 | **86** | Batches are full-width rows: full code, merchant and close time, "1 package" singular, a "Select all / Clear" toggle, and selection totals in words. Six figures in one strip. The phone action bar is two buttons side by side. |
| Accounting | 55 | **87** | Posting-off notice first. Three money positions with large USD then LBP figures. COD chart (real 30-day data, one currency at a time, verified switching to LBP 11,550,000). Work queue with quiet zeros. Ranked lists per currency for driver cash and amounts awaiting advance. Reconciliation with a pass/fail stamp. Section links instead of icon tiles. |

## What changed (all approved P1 and P2 items)
- **Loading:**
  - Waybill skeletons for all five screens, verified in the streamed HTML.
  - Tokens are set on `<html>` before first paint, so the old grey no longer flashes.
  - The canvas rule now also matches when `.v2` is on the same element.
  - Error boundary in the Waybill style.
- **Money:**
  - `fmtMoney` gives "USD 5.00" and "LBP 75,000"; `usdFirst` sorts every per-currency list.
  - Amounts come from the existing `formatMoney`, so no calculation changed.
- **Headers:**
  - Panel eyebrows removed.
  - Sidebar group labels are in sentence case.
  - Uppercase is kept only on stamps, table headers and the scan result (agreed exceptions).
- **Type:**
  - All off-scale sizes in the Waybill screens are mapped to the 9-step scale.
  - `.wb-num` has no tracking; `.wb-fig` (−0.025em) is used only at 20 px and up.
  - Panel titles and figures keep 600; tables and labels use 400 or 500.
- **Motion:**
  - One page entrance (180 ms fade, 4 px rise).
  - Section reveals removed.
  - Navigation and tab springs, count-up and stamp-in kept. All are off under reduced motion.
- **Bug found during review:**
  - `cn()` (tailwind-merge) treated `text-h2`, `text-meta` and the other scale names as colours. It dropped them whenever a colour class was in the same call, which is why the warehouse warning figures rendered small.
  - Fixed by registering the scale with tailwind-merge in `src/lib/utils.ts`. The current design doesn't use these names, so it isn't affected.

## Where Unslop advice was not applied (agreed)
- **Stamps, table headers and the scan result stay uppercase:** they're the rubber-stamp signature, and readable at a distance.
- **Status colours stay fully saturated:** ops and warehouse read them at a glance, and each comes with an icon and a label.
- **Sparklines stay on Received and Delivered only, and only when there's data.**
- **Delivered and failed stay green and red:** they're states.
- **Navigation and tab springs stay:** no visible overshoot.
- **Headline numbers still count up once per session.**

## Remaining defects (not fixed in this pass)
1. **Bulk selection bar** on Shipments (shared `BulkBar`) still uses the old navy `#0d1424`, so it looks off-palette in Waybill. It needs a Waybill variant.
2. **Header avatar** (shared `Header`) keeps its lavender tint from the current design.
3. **Sparse seed data:** shipments are concentrated on 23–28 Oct, so 30-day charts are mostly flat. This is real data, not a design defect, but the monotone curve makes the spikes look wavy. Consider a linear line for daily data.
4. **Uneven row heights:** the Delivery outcomes panel is shorter than the Drivers table beside it, leaving empty space below it at 1440.
5. **Recent receipts** (Warehouse) scrolls horizontally on phones. It could become stacked rows.
6. **Order details on phones:** the action buttons wrap onto two lines.
7. **Scan console not rendered:** no warehouse receipt is open, so it was reviewed in code only. Its type and surfaces were updated, and scan behaviour is unchanged.
8. **Accounting sub-pages** (advances, settlements, adjustments, transactions) are still in the current design.
