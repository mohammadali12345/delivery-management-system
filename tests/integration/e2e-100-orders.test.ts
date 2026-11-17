// Phase 8 — end-to-end workflow: one merchant hands over 100 orders.
//
//  1 register 100 orders            8 deliveries (incl. 2 COD differences)
//  2 pickup scanning (100)          9 failed, postponed and cancelled deliveries
//  3 warehouse receiving (97)      10 return check-in, merchant handover
//  4 missing packages (3)          11 driver cash settlements (one shortage)
//  5 merchant advance              12 merchant adjustments, offset on the next advance
//  6 assign to 2 drivers           13 final balances, reports and integrity checks
//  7 loading scans                14 balances paid off (driver repays, merchant repays)
//
// Along the way: duplicate and concurrent scans, unknown codes, role refusals, and
// a delivery recorded by mistake that a supervisor undoes.
//
// Steps 5, 11 and 12 post money. They run with posting switched on for this test
// only, using the PROPOSED policies (fee deducted from the merchant, fee-waived
// cancellation reversal, shortage carried by the driver). These are illustrative,
// NOT confirmed business rules (OPEN_QUESTIONS #1–#8).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Money } from "@/domain/money";
import { db } from "@/server/db";
import { getAccountBalance, ledgerIntegrity } from "@/server/ledger/ledger";
import { createOrder } from "@/server/modules/orders/service";
import { recordScan } from "@/server/modules/scanning/engine";
import { closePickupBatch, closeReceipt, createPickupBatch, createReceipt } from "@/server/modules/batches/service";
import { assignToDriver, closeDispatchRun } from "@/server/modules/dispatch/service";
import { cancelOrder, correctDelivery, recordOutcome } from "@/server/modules/delivery/service";
import { ForbiddenError } from "@/server/auth/guard";
import { recordBalancePayment } from "@/server/modules/finance/balances";
import { closeMerchantReturn, closeReturnReceipt, createMerchantReturn, createReturnReceipt } from "@/server/modules/returns/service";
import { approveAdvance, createAdvanceDraft, recordAdvancePayment } from "@/server/modules/finance/advances";
import { approveAdjustment, requestAdjustment } from "@/server/modules/finance/adjustments";
import { confirmSettlement, openSettlement } from "@/server/modules/finance/settlements";
import { financeChecks, merchantStatement } from "@/server/modules/finance/statements";
import { custodyIntegrity } from "@/server/modules/custody/queries";
import { REPORTS } from "@/server/modules/reports/reports";
import { asActor, makeMerchant, makeUser, makeZone, resetDb, type TestActor } from "../helpers";

let admin: TestActor, ops: TestActor, entry: TestActor, pickup: TestActor, wh: TestActor, acct: TestActor, d1: TestActor, d2: TestActor;
let merchant: { id: string }, zone: { id: string };
const scan = (a: TestActor, batchId: string, code: string) => recordScan(a, { batchId, code, clientScanId: randomUUID() });
const act = (a: TestActor, orderId: string, outcome: "DELIVERED" | "FAILED" | "POSTPONED" | "CANCEL_REQUESTED", extra: Record<string, string> = {}) =>
  recordOutcome(a, { orderId, outcome, clientActionId: randomUUID(), ...extra });
const usd = (v: string) => Money.of(v, "USD");

beforeAll(async () => {
  await resetDb();
  process.env.FINANCE_POSTING_ENABLED = "true";
  admin = asActor(await makeUser("SUPER_ADMIN"));
  ops = asActor(await makeUser("OPS_MANAGER"));
  entry = asActor(await makeUser("DATA_ENTRY"));
  pickup = asActor(await makeUser("PICKUP"));
  wh = asActor(await makeUser("WAREHOUSE"));
  acct = asActor(await makeUser("ACCOUNTANT"));
  d1 = asActor(await makeUser("DRIVER"));
  d2 = asActor(await makeUser("DRIVER"));
  merchant = await makeMerchant("E2E");
  zone = await makeZone("Achrafieh");
  await db.feeRule.create({ data: { scope: "GLOBAL", currency: "USD", amount: "5.00", createdById: admin.id } });
});
afterAll(() => {
  delete process.env.FINANCE_POSTING_ENABLED;
});

describe("100 orders from one merchant, end to end (illustrative financial policy)", () => {
  it("runs the whole chain and ends with exact, reconciled balances", { timeout: 300_000 }, async () => {
    // 1. Registration through the real service: COD $70.00, fee resolved from the $5 rule.
    const ids: string[] = [];
    for (let i = 0; i < 100; i++) {
      const r = await createOrder(entry, {
        merchantId: merchant.id, barcode: `E2E-${String(i).padStart(4, "0")}`, customerName: `Customer ${i}`, phone: "03 123 456",
        address: `Bldg ${i}, Main St`, zoneId: zone.id, codAmount: "70.00", currency: "USD",
      });
      if (!r.ok) throw new Error(JSON.stringify(r.errors));
      ids.push(r.data.id);
    }
    let orders = await db.order.findMany({ where: { id: { in: ids } }, orderBy: { barcode: "asc" } });
    expect(orders.every((o) => o.deliveryFee.toString() === "5" && o.status === "REGISTERED")).toBe(true);

    // 2. Pickup: all 100 scanned.
    const pk = await createPickupBatch(ops, { merchantId: merchant.id, assigneeId: pickup.id });
    // The first package is scanned 5 times at once (double trigger, retries): recorded once.
    const burst = await Promise.all(Array.from({ length: 5 }, () => scan(pickup, pk.id, orders[0]!.barcode)));
    expect(burst.filter((r) => r.result === "OK")).toHaveLength(1);
    expect(burst.filter((r) => r.result === "DUPLICATE")).toHaveLength(4);
    for (const o of orders.slice(1)) expect((await scan(pickup, pk.id, o.barcode)).result).toBe("OK");
    expect((await scan(pickup, pk.id, "NOT-REGISTERED-777")).result).toBe("UNKNOWN");
    expect(await db.custodyEvent.count({ where: { orderId: orders[0]!.id, toCustody: "WITH_PICKUP_AGENT" } })).toBe(1);
    // Roles: a driver cannot open pickup batches, data entry cannot touch money, ops cannot approve advances.
    await expect(createPickupBatch(d1, { merchantId: merchant.id, assigneeId: d1.id })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createAdvanceDraft(entry, { merchantId: merchant.id, currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await closePickupBatch(pickup, pk.id, {})).toMatchObject({ collected: 100, notCollected: 0 });

    // 3–4. Warehouse receives 97; 3 are missing (attributed to the pickup employee).
    const wr = await createReceipt(wh, { pickupBatchIds: [pk.id] });
    for (const o of orders.slice(0, 97)) await scan(wh, wr.id, o.barcode);
    expect((await scan(wh, wr.id, orders[5]!.barcode)).result).toBe("DUPLICATE");
    expect(await closeReceipt(wh, wr.id, { note: "Three parcels not in the van" })).toMatchObject({ received: 97, missing: 3 });
    expect(await db.order.count({ where: { custody: "MISSING", custodyHolderId: pickup.id } })).toBe(3);
    expect(await db.order.count({ where: { merchantFinStatus: "ELIGIBLE" } })).toBe(97); // pickup never made them eligible

    // 5. Merchant advance on the 97 verified orders: 97 × $70 − 97 × $5 = $6,305.
    const adv1 = await createAdvanceDraft(acct, { merchantId: merchant.id, currency: "USD" });
    expect(adv1).toMatchObject({ orders: 97, gross: "6790.00", fees: "485.00", net: "6305.00" });
    await expect(approveAdvance(ops, adv1.id)).rejects.toBeInstanceOf(ForbiddenError);
    await approveAdvance(acct, adv1.id);
    // The same payment submitted twice (double click / retry) is recorded once; overpaying is refused.
    const payId = randomUUID();
    await recordAdvancePayment(acct, adv1.id, { amount: "6305", method: "CASH", clientPaymentId: payId });
    expect(await recordAdvancePayment(acct, adv1.id, { amount: "6305", method: "CASH", clientPaymentId: payId })).toMatchObject({ replay: true });
    await expect(recordAdvancePayment(acct, adv1.id, { amount: "1", method: "CASH", clientPaymentId: randomUUID() })).rejects.toThrow();
    expect(await db.advancePayment.count()).toBe(1);

    // 6–7. Assign 50 + 47 to two drivers and load them.
    const verified = orders.slice(0, 97);
    const runs = [await assignToDriver(ops, { driverId: d1.id, orderIds: verified.slice(0, 50).map((o) => o.id) }), await assignToDriver(ops, { driverId: d2.id, orderIds: verified.slice(50).map((o) => o.id) })];
    for (const [i, run] of runs.entries()) {
      for (const o of (i === 0 ? verified.slice(0, 50) : verified.slice(50))) expect((await scan(wh, run.batchId, o.barcode)).result).toBe("OK");
      await closeDispatchRun(wh, run.batchId);
    }
    expect(await db.order.count({ where: { custody: "WITH_DRIVER" } })).toBe(97);

    // 8–9. Outcomes: driver 1 delivers 45 (one paid $60), fails 3, postpones 2.
    //               driver 2 delivers 40 (one paid $65), 4 customers refuse (cancelled), fails 3.
    const a1 = verified.slice(0, 50);
    const a2 = verified.slice(50);
    for (const [i, o] of a1.slice(0, 45).entries()) await act(d1, o.id, "DELIVERED", i === 0 ? { codCollected: "60", reason: "Customer paid less" } : { codCollected: "70" });
    // Driver 1 tapped "delivered" on the wrong package: a supervisor undoes it, then the real delivery is recorded.
    await correctDelivery(ops, { orderId: a1[1]!.id, reason: "Driver tapped the wrong package" });
    expect(await db.order.findUniqueOrThrow({ where: { id: a1[1]!.id } })).toMatchObject({ status: "OUT_FOR_DELIVERY", custody: "WITH_DRIVER", codStatus: "NOT_COLLECTED" });
    await act(d1, a1[1]!.id, "DELIVERED", { codCollected: "70" });
    for (const o of a1.slice(45, 48)) await act(d1, o.id, "FAILED", { reason: "Customer not answering" });
    for (const o of a1.slice(48)) await act(d1, o.id, "POSTPONED", { reason: "Customer asked to come later", postponedUntil: "2099-01-01" });
    for (const [i, o] of a2.slice(0, 40).entries()) await act(d2, o.id, "DELIVERED", i === 0 ? { codCollected: "65", reason: "Customer paid less" } : { codCollected: "70" });
    for (const o of a2.slice(40, 44)) {
      await act(d2, o.id, "CANCEL_REQUESTED", { reason: "Customer refused the package" });
      await cancelOrder(ops, { orderId: o.id, reason: "Customer refused" });
    }
    for (const o of a2.slice(44)) await act(d2, o.id, "FAILED", { reason: "Wrong or incomplete address" });
    // The 4 cancelled orders were already advanced: flagged, nothing reversed automatically.
    expect(await db.order.count({ where: { merchantFinStatus: "ADJUSTMENT_PENDING" } })).toBe(4);
    expect(await db.journalEntry.count({ where: { type: "ADJUSTMENT" } })).toBe(0);

    // 10. Check-ins: driver 1 returns 5 undelivered; driver 2 returns 3 failed + 4 cancelled.
    for (const [driver, expectBack] of [[d1, 5], [d2, 7]] as const) {
      const rr = await createReturnReceipt(wh, { driverId: driver.id });
      expect(rr.expected).toBe(expectBack);
      const held = await db.order.findMany({ where: { custody: "WITH_DRIVER", custodyHolderId: driver.id } });
      for (const o of held) await scan(wh, rr.id, o.barcode);
      expect(await closeReturnReceipt(wh, rr.id, {})).toMatchObject({ received: expectBack, missing: 0 });
    }
    const handover = await createMerchantReturn(ops, { merchantId: merchant.id, assigneeId: pickup.id });
    expect(handover.expected).toBe(4);
    for (const o of a2.slice(40, 44)) await scan(pickup, handover.id, o.barcode);
    await closeMerchantReturn(pickup, handover.id);
    expect(await db.order.count({ where: { custody: "RETURNED_TO_MERCHANT" } })).toBe(4);

    // 11. Settlements: driver 1 owes $3,140 (44 × 70 + 60) and hands over exactly that;
    //     driver 2 owes $2,795 (39 × 70 + 65) and is $20 short.
    const s1 = await openSettlement(acct, { driverId: d1.id, currency: "USD" });
    expect(s1.expected).toBe("3140.00");
    await confirmSettlement(acct, s1.id, { received: "3140" });
    const s2 = await openSettlement(acct, { driverId: d2.id, currency: "USD" });
    expect(s2.expected).toBe("2795.00");
    await confirmSettlement(acct, s2.id, { received: "2775", note: "Short $20 — driver will repay" });

    // 12. Adjustments: the 4 advanced-then-cancelled orders ($65 advanced each) and the
    //     two COD differences ($10 and $5). Approved by a different person, then offset
    //     against the next advance on the 5 failed / postponed orders re-received later.
    const cancelled = a2.slice(40, 44);
    const adjIds: string[] = [];
    for (const o of cancelled) adjIds.push((await requestAdjustment(acct, { merchantId: merchant.id, currency: "USD", type: "CANCELLATION_REVERSAL", amount: "65", reason: "Cancelled after advance (fee waived — illustrative)", orderId: o.id })).id);
    adjIds.push((await requestAdjustment(acct, { merchantId: merchant.id, currency: "USD", type: "COD_DISCREPANCY", amount: "10", reason: "Customer paid $60 of $70", orderId: a1[0]!.id })).id);
    adjIds.push((await requestAdjustment(acct, { merchantId: merchant.id, currency: "USD", type: "COD_DISCREPANCY", amount: "5", reason: "Customer paid $65 of $70", orderId: a2[0]!.id })).id);
    for (const id of adjIds) await approveAdjustment(admin, id, "Agreed with merchant");
    const merchantAcc = await db.account.findFirstOrThrow({ where: { type: "MERCHANT", ownerId: merchant.id } });
    expect((await getAccountBalance(merchantAcc.id)).toStorage()).toBe("275.00"); // merchant owes 4 × 65 + 10 + 5

    // Three missing packages are found and received later → eligible → second advance.
    const er = await createReceipt(wh, { pickupBatchIds: [] });
    for (const o of orders.slice(97)) await scan(wh, er.id, o.barcode);
    await closeReceipt(wh, er.id, {});
    const adv2 = await createAdvanceDraft(acct, { merchantId: merchant.id, currency: "USD" });
    expect(adv2).toMatchObject({ orders: 3, gross: "210.00", fees: "15.00", net: "195.00" });
    // Offsets may bring the advance to zero, never below (proposed #6): offset $195 of the $275 owed.
    await expect(approveAdvance(acct, adv2.id, { offsets: adjIds.map((id) => ({ adjustmentId: id, amount: "65" })) })).rejects.toThrow();
    const approved2 = await approveAdvance(acct, adv2.id, { offsets: [adjIds[0]!, adjIds[1]!, adjIds[2]!].map((id) => ({ adjustmentId: id, amount: "65" })) });
    expect(approved2).toMatchObject({ net: "0.00", status: "PAID" });

    // 13. Final balances.
    expect((await getAccountBalance(merchantAcc.id)).toStorage()).toBe("80.00"); // still owed by the merchant: 65 + 10 + 5
    const driver2Acc = await db.account.findFirstOrThrow({ where: { type: "DRIVER", ownerId: d2.id } });
    expect((await getAccountBalance(driver2Acc.id)).toStorage()).toBe("20.00");
    const driver1Acc = await db.account.findFirstOrThrow({ where: { type: "DRIVER", ownerId: d1.id } });
    expect((await getAccountBalance(driver1Acc.id)).toStorage()).toBe("0.00");
    const cash = await db.account.findFirstOrThrow({ where: { type: "CASHBOX", currency: "USD" } });
    // Cash box: −6,305 paid to the merchant + 3,140 + 2,775 received from drivers.
    expect((await getAccountBalance(cash.id)).toStorage()).toBe("-390.00");
    const feeRevenue = await db.account.findFirstOrThrow({ where: { type: "REVENUE_DELIVERY", currency: "USD" } });
    expect((await getAccountBalance(feeRevenue.id)).toStorage()).toBe("-500.00"); // 100 orders × $5 earned

    expect((await ledgerIntegrity()).every((l) => l.balanced)).toBe(true);
    expect((await financeChecks()).ok).toBe(true);
    expect(await custodyIntegrity()).toMatchObject({ ok: true, total: 100 });

    const st = await merchantStatement(merchant.id, "USD");
    expect(st.closing.toStorage()).toBe(usd("80").negate().toStorage()); // statement: merchant owes $80

    orders = await db.order.findMany({ where: { id: { in: ids } } });
    const count = (pred: (o: (typeof orders)[number]) => boolean) => orders.filter(pred).length;
    expect(count((o) => o.status === "DELIVERED" && o.codStatus === "SETTLED")).toBe(85);
    expect(count((o) => o.status === "CANCELLED" && o.returnStage === "RETURNED_TO_MERCHANT" && o.merchantFinStatus === "ADJUSTED")).toBe(4);
    expect(count((o) => o.status === "IN_WAREHOUSE" && o.custody === "AT_WAREHOUSE")).toBe(11); // 8 to re-dispatch + 3 found

    const delivery = await REPORTS.find((r) => r.key === "delivery")!.run({}, 1000);
    expect(delivery.rows.at(-1)).toMatchObject({ created: 100, delivered: 85, failed: 6, postponed: 2, cancelled: 4 });

    // 14. Balances paid off: driver 2 repays the $20 shortage, the merchant pays the $80 it owes.
    await expect(recordBalancePayment(acct, { kind: "DRIVER_REPAYMENT", partyId: d2.id, currency: "USD", amount: "25", method: "CASH", note: "Repayment", clientPaymentId: randomUUID() })).rejects.toThrow(/at most/);
    await recordBalancePayment(acct, { kind: "DRIVER_REPAYMENT", partyId: d2.id, currency: "USD", amount: "20", method: "CASH", note: "Shortage repaid", clientPaymentId: randomUUID() });
    await recordBalancePayment(acct, { kind: "MERCHANT_REPAYMENT", partyId: merchant.id, currency: "USD", amount: "80", method: "WHISH", reference: "WH-9", note: "Balance settled", clientPaymentId: randomUUID() });
    expect((await getAccountBalance(driver2Acc.id)).toStorage()).toBe("0.00");
    expect((await getAccountBalance(merchantAcc.id)).toStorage()).toBe("0.00");
    expect((await getAccountBalance(cash.id)).toStorage()).toBe("-370.00"); // −390 + 20 from the driver (the $80 went to the Whish wallet)
    expect((await merchantStatement(merchant.id, "USD")).closing.toStorage()).toBe("0.00");
    expect((await financeChecks()).ok).toBe(true);
  });
});
