# User Roles & Permission Matrix

> Status: **Phase 0 proposal — awaiting approval.** Permissions are enforced in backend services; the UI only hides what the backend would reject anyway.

Legend: ✅ full · 👁 view only · 🔸 limited (see note) · — none

| Capability | Super Admin | Ops Manager | Data Entry | Pickup | Warehouse | Driver | Accountant | Merchant |
|---|---|---|---|---|---|---|---|---|
| Dashboard (operations) | ✅ | ✅ | 🔸¹ | 🔸¹ | 🔸¹ | 🔸¹ | 👁 | 🔸² |
| Create / import orders | ✅ | ✅ | ✅ | — | — | — | — | 🔸³ |
| Edit order (before warehouse) | ✅ | ✅ | ✅ | — | — | — | — | 🔸³ |
| Edit COD / fee after warehouse | ✅ | 🔸⁴ | — | — | — | — | 🔸⁴ | — |
| Validate merchant-created orders | ✅ | ✅ | ✅ | — | — | — | — | — |
| View all orders | ✅ | ✅ | ✅ | 🔸⁵ | ✅ | 🔸⁵ | 👁 | 🔸² |
| Pickup batches & scanning | ✅ | ✅ | — | 🔸⁵ | — | — | — | — |
| Warehouse receiving | ✅ | ✅ | — | — | ✅ | — | — | — |
| Dispatch & loading scans | ✅ | ✅ | — | — | ✅ | — | — | — |
| Delivery status updates | ✅ | ✅ | — | — | — | 🔸⁵ | — | — |
| Confirm cancellation | ✅ | ✅ | — | — | — | — | — | 🔸⁶ |
| Return receiving / merchant handover | ✅ | ✅ | — | 🔸⁵ | ✅ | — | — | — |
| WhatsApp contact action | ✅ | ✅ | ✅ | ✅ | ✅ | 🔸⁵ | — | — |
| Calculate advance (draft) | ✅ | 👁 | — | — | — | — | ✅ | — |
| Approve advance | ✅ | — | — | — | — | — | ✅ | — |
| Record advance payment | ✅ | — | — | — | — | — | ✅ | — |
| Approve manual adjustment | ✅ | — | — | — | — | — | 🔸⁷ | — |
| Driver settlement | ✅ | 👁 | — | — | — | 👁⁵ | ✅ | — |
| Write off shortage | ✅ | — | — | — | — | — | — | — |
| Merchant statements | ✅ | 👁 | — | — | — | — | ✅ | 🔸² |
| Financial reports | ✅ | 👁 | — | — | — | — | ✅ | — |
| Manage merchants | ✅ | ✅ | — | — | — | — | 👁 | 🔸⁸ |
| Manage users / drivers | ✅ | ✅ | — | — | — | — | — | — |
| Fee rules & settings | ✅ | 🔸⁹ | — | — | — | — | 👁 | — |
| Exchange rate | ✅ | — | — | — | — | — | ✅ | — |
| Audit log | ✅ | 👁 | — | — | — | — | 👁 | — |

Notes:
1. Role-specific dashboard (e.g. warehouse sees today's receiving/dispatch; driver sees own day).
2. Only their own merchant's data — enforced by `scope(ctx)`; other merchants' records return 404.
3. Merchant portal order creation (phase 6 / possibly phase 2 of the project) lands in `PENDING_VALIDATION`; editable only until validated.
4. Requires reason; if the order is already in an approved advance, an adjustment is created automatically.
5. Only records assigned to them (their pickup batches / their dispatched orders / their settlements).
6. ❓ If merchants are allowed to confirm/request cancellations from the portal.
7. ❓ Only if the business wants accountants to approve manual adjustments; otherwise Super Admin only. Approver must differ from requester.
8. Own profile only.
9. Can propose; Super Admin activates (or full, if the client prefers).

Permission keys added in the completion pass: `missing.resolve` (Super Admin, Ops) marks a missing package found or declares it lost; `delivery.correct` (Super Admin, Ops) undoes a delivery recorded by mistake before its cash is settled. Balance payments use the existing accounting permissions (`accounting.settlements` for driver repayments, `accounting.advances` for merchant payments).

Permission keys added in Phase 4: `orders.cancel` (Super Admin, Ops) confirms or makes cancellations; `returns.handover` (Super Admin, Ops, Warehouse, Pickup — pickup employees only for handovers assigned to them) runs merchant handovers. Drivers record delivery outcomes only for packages they hold; Ops can record on a driver's behalf with a note.

## Separation of duties (recommended)

- The person who **requests** a manual adjustment cannot **approve** it.
- Shortage write-offs are Super Admin only.
- Drivers can never set expected COD, fees or exchange rates.
- Every action in the finance columns writes an `AuditLog` row.
