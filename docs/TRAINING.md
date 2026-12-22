# Staff Training Guide

Short, role-by-role guides for the first days. Each person only sees the screens their role allows.

## Everyone

- Sign in with your email and password. Never share your account: every scan, delivery and payment is recorded with your name.
- Change your password from your name menu (staff) or the key icon at the top (drivers and merchants).
- Forgot it? Ask an administrator: Employees → Reset password. They give you a temporary password, and you choose your own when you sign in.
- **Scanners**: click into the scan box once; after that, every scan goes in automatically (the box never locks). Green = accepted, orange = check, red = refused — read the message under the result. A repeated scan is recorded as a duplicate and changes nothing.
- If the connection drops while scanning, keep scanning: codes are queued and sent again safely, and nothing is recorded twice.

## Data entry

1. **Orders → New order**: pick the merchant (remembered for the next order), type the recipient, phone, address, area and COD. `Ctrl + Enter` saves and starts the next one.
2. **Orders → Import** for spreadsheets: download the template, upload, read the row-by-row check, then import only the valid rows.
3. Fix mistakes from the order page → **Edit**. Before pickup almost everything is editable; after pickup, amounts need a manager and a reason.
4. An order entered by mistake and never collected: **Void** (with a reason).

## Pickup employee

1. **Pickup → New pickup batch** at the merchant. The list shows every registered order of that merchant.
2. Scan every package you take. "Not on list" means a registered order that was added to your batch.
3. **Review & close** before leaving. If packages are missing, write why (e.g. "merchant could not find 2").
4. Returns to merchants: **Returns → Merchant handover** (if assigned to you): scan each package as you hand it over.

## Warehouse

1. **Warehouse → Receive**: select the pickup batches that arrived and open one receipt. Scan every package. Close with a note if some are missing — they go to the missing queue, still attributed to the pickup employee.
2. **Dispatch**: select packages (filter by area / merchant), choose the driver, **Assign**. Assigning moves nothing.
3. Open the driver's run and **scan each package as it goes into the vehicle**. Only scanned packages are with the driver. Print the **Manifest** for the driver to sign.
4. Evening: **Returns → Driver check-in** for each driver. Scan everything they bring back (returns, failed, postponed). Close; anything not brought back is marked missing, unless operations approve that the driver keeps it overnight.

## Driver (phone)

1. **Today** lists what you carry. Open a delivery: call, WhatsApp ("I'm on my way") or Maps.
2. At the door: **Delivered** → confirm the cash received. If the customer paid a different amount, enter it and choose why.
3. Not home / no answer: **Not delivered** with the reason. Customer wants another day: **Postpone** with the date.
4. Customer refuses: **Customer refuses / cancel** — operations confirm it. Keep the package and bring it back.
5. **Cash** shows the money you hold, per currency. Hand it to accounting at the end of the shift.

## Operations manager

- Dashboard **attention** list: missing packages, returns still with drivers, cancellation requests, 3+ failed attempts, COD differences.
- **Returns → Needs decision**: confirm or decline cancellation requests (on the order page).
- Reassign packages between drivers from **Dispatch → Assigned, not loaded** (a reason is required).
- Approve that a driver keeps undelivered packages overnight at check-in (cancelled packages must always come back).
- **Missing packages** (Warehouse → Inventory → Missing): open the order. If the package turns up, scanning it in any receipt or check-in records it as found; if it cannot be scanned, **Mark found** (with what happened). If it will not be recovered, **Declare lost** — this is final and stays attributed to the last person who held it.
- **Delivered by mistake** (wrong package tapped): open the order → **Undo delivery** with the reason. Possible only before accounting has put that cash in a settlement; the driver then records the real outcome.

## Accountant

- **Accounting → Merchant advances**: prepare a draft from verified orders; review, remove orders if needed.
- **Driver settlements**: prepare a settlement for a driver, count the cash and enter it; the difference is shown before confirming.
- **Adjustments**: request charges or credits for merchants (cancellations after an advance, COD differences, corrections). Another person approves.
- **Balance payments**: a driver repaying a shortage (Driver settlements → **Record repayment**), a merchant paying back what it owes or a merchant credit paid out (Merchant → Finance tab). The amount can never exceed the balance; add a note.
- **Approving and paying advances, confirming settlements, approving adjustments and balance payments are switched off** until the company confirms the financial rules. The screens show the figures; the buttons are locked.

## Merchant (portal)

- **My orders**: search and filter your orders; open one to follow it from pickup to delivery.
- **Returns**: cancelled orders on their way back, and the ones already returned to you.
- **Statements**: your balance, advances and payments, per currency.
