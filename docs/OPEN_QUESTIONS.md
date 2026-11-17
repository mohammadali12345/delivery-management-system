# Open Business-Rule Questions

> **What is blocked (2026-11-18):** everything in the system is built and tested, but **money is not posted** (`FINANCE_POSTING_ENABLED=false`) until #1–#8 and #20 are answered. To unblock: answer each of #1–#8 and #20 (or reply "OK" to the recommended default). The answers are then written into `src/domain/finance-policy.ts`, the finance tests are re-run with the confirmed rules (today they run with the proposed defaults, labelled illustrative), and posting is switched on.

> **Phase 1 provisional defaults:** only non-financial technical defaults were applied.
> - **#3:** the fee engine supports zone and merchant rules, but only the documented global $5 USD rule is seeded.
> - **#12:** barcodes are unique per merchant, plus an internal tracking code.
> - **#13:** unknown scans are reported as "unknown".
> - **#14:** merchant order creation is not built yet.
> - **#15:** the UI is RTL-ready with English text.
> - **#16:** placeholder brand "Relay".
>
> **Phase 4 provisional operational defaults (no financial effect, easy to change):**
> - **#9:** a different amount collected is recorded with a reason and flagged as a COD discrepancy for review. No adjustment is created.
> - **#10:** drivers check in everything undelivered; Ops can approve that a driver keeps non-cancelled packages overnight. Cancelled packages must always come back.
> - **#11:** the driver requests a cancellation and Ops confirms or declines; 3 failed attempts put the order in the "Needs decision" queue.
>
> **Nothing from #1, #2, #4–#8 has been implemented.** Those are the financial policies.

Each question has a **recommended default**. If the client agrees with a default, reply "OK" for that number. Questions 1–8 block financial implementation (Phase 5) and must be settled before it starts; the others can be settled later.

## Money (blocking)

1. **Cancellation / return fee.** When a prepaid order is cancelled, what does the merchant owe back?
   - Options: fee waived (owes what was advanced) · delivery fee kept (owes advance + fee) · fixed return fee · % of the delivery fee.
   - **Recommended:** per-merchant setting; system default = *delivery fee kept* (the trip happened). Same question for cancellations **before** the advance was paid: charge a return fee or not?
2. **Who pays the delivery fee?** Is the invoice COD amount always the full amount collected from the customer, with the fee always deducted from the merchant? Or does the customer sometimes pay the fee on top?
   - **Recommended:** COD = total collected from the customer; the fee is always charged to the merchant. An optional "customer pays delivery" flag can come later.
3. **Fee by area?** Does the fee vary by zone (e.g. Beirut vs. outside Beirut) or only by merchant?
   - **Recommended:** support both. Priority: order override > merchant+zone > merchant > zone > global $5.
4. **Currencies.** Do LBP-priced orders exist? Can a customer pay a USD order in LBP (or in a mix)? If so, whose rate applies?
   - **Recommended:** orders are USD or LBP. Drivers may record payment in the other currency only at the daily rate set by the accountant. Drivers can never type a rate.
5. **Advance timing.** Is the merchant paid per pickup batch, once a day, or whenever the accountant chooses?
   - **Recommended:** on demand. The accountant pulls all eligible verified orders for a merchant and currency into an advance.
6. **Negative net advance.** If offsets are larger than the new orders (the merchant owes us), what happens?
   - **Recommended:** the advance pays $0 and the remainder stays as "merchant owes us", carried to the next advance. The merchant can also pay it back directly.
7. **Driver shortages.** Is a shortage deducted from driver pay, carried as debt, or written off? Are driver wages or per-delivery commissions in scope?
   - **Recommended:** carried as driver debt. Write-off needs Super Admin approval. Driver pay/commission is out of v1 scope.
8. **Payment methods.** How is money paid and received: cash only, or also Whish / OMT / bank transfer? Can recipients pay the driver by transfer?
   - **Recommended:** cash USD, cash LBP, Whish, OMT. Transfers are marked "pending verification" until the accountant confirms them.

20. **Lost packages.** When a package is declared lost, what does the company owe the merchant, and does the last responsible employee or driver pay any of it?
    - Options: merchant gets the full COD · COD minus the delivery fee · a declared value · nothing (merchant's risk). Separately: charge the responsible driver / pickup employee (all, part, none).
    - **Recommended:** the merchant is credited COD − delivery fee through an approved adjustment; charging the responsible person is decided case by case by the Super Admin (not automatic).
    - Today: "Declare lost" is built; it only flags an already-advanced order for review. Nothing is credited or charged automatically.

## Operations

9. **Partial delivery.** The customer accepts only some items, or pays less. How should that be handled?
   - **Recommended (v1):** record as delivered with a COD discrepancy (reason required). The merchant agrees or disagrees, and an approved discrepancy becomes a merchant adjustment. No order splitting.
10. **Postponed and failed packages.** Must they be scanned back into the warehouse every evening, or may the driver keep them for the next day?
    - **Recommended:** scan back every evening, unless Ops approves keeping them.
11. **Cancellation authority.** Who confirms a cancellation: the driver directly, Ops, or the merchant?
    - **Recommended:** the driver requests it, and Ops confirms. A configurable limit on failed attempts (default 3) puts the order in the review list.
12. **Barcodes.** Does every invoice have a printed barcode? What format is it (Code128, QR…)? Can two merchants have the same code?
    - **Recommended:** barcodes are unique per merchant, plus our own internal tracking code. Invoices without a barcode get a printed internal label (phase 2) or are scanned by tracking code.
13. **Unregistered packages at pickup.** If the pickup employee scans a barcode that was never registered, what happens?
    - **Recommended:** it is logged as "unknown". The package is still collected and flagged; data entry registers it, then it is scanned again at the warehouse.

## Scope & product

14. **Merchant self-service order creation:** in v1 or phase 2? **Recommended:** phase 2. In v1 the portal is read-only, plus statements.
15. **Arabic:** full Arabic UI in v1, Arabic for the driver app only, or architecture only? **Recommended:** RTL-ready architecture plus Arabic driver app in v1. Full Arabic in phase 2.
16. **Brand:** company name, logo and preferred colours? The proposed palette in DESIGN_SYSTEM.md is used until these are supplied.
17. **Existing data:** are there merchant, driver or zone lists (Excel) to import at launch?
18. **Hosting:** does the client agree to a small VPS (~$5–12/month) plus backup storage (~$1/month), paid by the client? Is there a domain already?
19. **Volume:** roughly how many orders per day today, and how many staff use the system at the same time? This is used to size the server.
