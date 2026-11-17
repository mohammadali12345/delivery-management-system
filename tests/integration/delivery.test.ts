// Phase 4 — dispatch, loading, delivery outcomes, cancellations and returns,
// against real PostgreSQL.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/auth/guard";
import { recordScan } from "@/server/modules/scanning/engine";
import { closePickupBatch, closeReceipt, createPickupBatch, createReceipt, BatchError } from "@/server/modules/batches/service";
import { assignToDriver, closeDispatchRun, unassignOrders } from "@/server/modules/dispatch/service";
import { cancelOrder, correctDelivery, DeliveryError, recordOutcome, rejectCancelRequest } from "@/server/modules/delivery/service";
import { openSettlement } from "@/server/modules/finance/settlements";
import { closeMerchantReturn, closeReturnReceipt, createMerchantReturn, createReturnReceipt } from "@/server/modules/returns/service";
import { custodyIntegrity } from "@/server/modules/custody/queries";
import { asActor, makeMerchant, makeOrders, makeUser, makeZone, resetDb, type TestActor } from "../helpers";

let ops: TestActor, pickup: TestActor, wh: TestActor, driverA: TestActor, driverB: TestActor, dataEntry: TestActor, accountant: TestActor;
let merchant: { id: string }, other: { id: string }, zone: { id: string };

const scan = (a: TestActor, batchId: string, code: string, id: string = randomUUID()) => recordScan(a, { batchId, code, clientScanId: id });
const act = (a: TestActor, orderId: string, outcome: "DELIVERED" | "FAILED" | "POSTPONED" | "CANCEL_REQUESTED", extra: Record<string, string> = {}) =>
  recordOutcome(a, { orderId, outcome, clientActionId: randomUUID(), ...extra });

/** Registers orders and runs them through pickup and warehouse receipt. */
async function inWarehouse(n: number, merchantId = merchant.id, opts: { cod?: string } = {}) {
  const orders = await makeOrders(n, { merchantId, zoneId: zone.id, createdById: dataEntry.id, ...opts });
  const pk = await createPickupBatch(ops, { merchantId, assigneeId: pickup.id });
  for (const o of orders) await scan(pickup, pk.id, o.barcode);
  await closePickupBatch(pickup, pk.id, {});
  const wr = await createReceipt(wh, { pickupBatchIds: [pk.id] });
  for (const o of orders) await scan(wh, wr.id, o.barcode);
  await closeReceipt(wh, wr.id, {});
  return orders;
}

/** Assigns and loads orders onto a driver; returns the run id. */
async function loaded(orders: { id: string; barcode: string }[], driver: TestActor) {
  const run = await assignToDriver(ops, { driverId: driver.id, orderIds: orders.map((o) => o.id) });
  for (const o of orders) expect((await scan(wh, run.batchId, o.barcode)).result).toBe("OK");
  await closeDispatchRun(wh, run.batchId);
  return run.batchId;
}

beforeEach(async () => {
  await resetDb();
  ops = asActor(await makeUser("OPS_MANAGER"));
  pickup = asActor(await makeUser("PICKUP"));
  wh = asActor(await makeUser("WAREHOUSE"));
  driverA = asActor(await makeUser("DRIVER"));
  driverB = asActor(await makeUser("DRIVER"));
  dataEntry = asActor(await makeUser("DATA_ENTRY"));
  accountant = asActor(await makeUser("ACCOUNTANT"));
  merchant = await makeMerchant("MRC");
  other = await makeMerchant("OTH");
  zone = await makeZone();
});

describe("Dispatch and loading", () => {
  it("assigns, loads only what is on the run, and reports not-loaded packages at close", async () => {
    const orders = await inWarehouse(5);
    const run = await assignToDriver(ops, { driverId: driverA.id, orderIds: orders.slice(0, 4).map((o) => o.id) });
    expect(run).toMatchObject({ assigned: 4, reassigned: 0, skipped: [] });

    // Assignment alone moves nothing.
    const assigned = await db.order.findMany({ where: { id: { in: orders.slice(0, 4).map((o) => o.id) } } });
    expect(assigned.every((o) => o.custody === "AT_WAREHOUSE" && o.status === "IN_WAREHOUSE" && o.assignedBatchId === run.batchId)).toBe(true);

    expect((await scan(wh, run.batchId, orders[0]!.barcode)).result).toBe("OK");
    expect((await scan(wh, run.batchId, orders[0]!.barcode)).result).toBe("DUPLICATE");
    expect((await scan(wh, run.batchId, orders[4]!.barcode)).result).toBe("INVALID_STATE"); // not assigned to this run
    expect((await scan(wh, run.batchId, "NO-SUCH-CODE")).result).toBe("UNKNOWN");
    expect((await scan(wh, run.batchId, orders[1]!.trackingCode)).result).toBe("OK");

    await expect(closeDispatchRun(wh, run.batchId)).rejects.toBeInstanceOf(BatchError);
    const closed = await closeDispatchRun(wh, run.batchId, "Two parcels not found on the shelf");
    expect(closed).toMatchObject({ status: "CLOSED", loaded: 2, notLoaded: 2 });

    const after = await db.order.findMany({ where: { id: { in: orders.map((o) => o.id) } }, orderBy: { trackingCode: "asc" } });
    expect(after.slice(0, 2).every((o) => o.custody === "WITH_DRIVER" && o.custodyHolderId === driverA.id && o.status === "OUT_FOR_DELIVERY" && o.driverId === driverA.id && o.dispatchedAt)).toBe(true);
    expect(after.slice(2).every((o) => o.custody === "AT_WAREHOUSE" && o.status === "IN_WAREHOUSE" && o.assignedBatchId === null)).toBe(true);
    expect(await custodyIntegrity()).toMatchObject({ ok: true });
  });

  it("refuses packages assigned to another driver and requires a reason to reassign", async () => {
    const orders = await inWarehouse(3);
    const runA = await assignToDriver(ops, { driverId: driverA.id, orderIds: orders.map((o) => o.id) });
    const runB = await assignToDriver(ops, { driverId: driverB.id, orderIds: [orders[0]!.id] });
    expect(runB.assigned).toBe(0);
    expect(runB.skipped[0]!.reason).toMatch(/give a reason/);

    expect((await scan(wh, runB.batchId, orders[1]!.barcode)).result).toBe("WRONG_BATCH");

    const moved = await assignToDriver(ops, { driverId: driverB.id, orderIds: [orders[0]!.id], reassignReason: "Driver A's van is full" });
    expect(moved.reassigned).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } })).assignedBatchId).toBe(runB.batchId);
    expect(await db.batchItem.count({ where: { batchId: runA.batchId } })).toBe(2);
    expect(await db.auditLog.count({ where: { action: "dispatch.reassign" } })).toBe(1);

    // Loaded packages cannot be unassigned; unloaded ones can.
    await scan(wh, runA.batchId, orders[1]!.barcode);
    const un = await unassignOrders(ops, { orderIds: [orders[1]!.id, orders[2]!.id], reason: "Route changed" });
    expect(un.removed).toBe(1);
    expect(un.skipped[0]!.reason).toMatch(/already loaded/);
  });

  it("serialises concurrent loading scans: one move, one duplicate", async () => {
    const [o] = await inWarehouse(1);
    const run = await assignToDriver(ops, { driverId: driverA.id, orderIds: [o!.id] });
    const results = await Promise.all(Array.from({ length: 6 }, () => scan(wh, run.batchId, o!.barcode)));
    expect(results.filter((r) => r.result === "OK")).toHaveLength(1);
    expect(results.filter((r) => r.result === "DUPLICATE")).toHaveLength(5);
    expect(await db.custodyEvent.count({ where: { orderId: o!.id, toCustody: "WITH_DRIVER" } })).toBe(1);
  });

  it("never lets two drivers' runs hold the same package, even when assigned concurrently", async () => {
    const [o] = await inWarehouse(1);
    const r = await Promise.all([
      assignToDriver(ops, { driverId: driverA.id, orderIds: [o!.id] }),
      assignToDriver(ops, { driverId: driverB.id, orderIds: [o!.id] }),
    ]);
    expect(r.reduce((a, x) => a + x.assigned, 0)).toBe(1);
    expect(await db.batchItem.count({ where: { orderId: o!.id, batch: { type: "DISPATCH", status: "OPEN" } } })).toBe(1);
  });

  it("enforces roles: drivers and data entry cannot dispatch or load", async () => {
    const [o] = await inWarehouse(1);
    await expect(assignToDriver(driverA, { driverId: driverA.id, orderIds: [o!.id] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(assignToDriver(dataEntry, { driverId: driverA.id, orderIds: [o!.id] })).rejects.toBeInstanceOf(ForbiddenError);
    const run = await assignToDriver(wh, { driverId: driverA.id, orderIds: [o!.id] });
    await expect(scan(driverA, run.batchId, o!.barcode)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(assignToDriver(ops, { driverId: wh.id, orderIds: [o!.id] })).rejects.toBeInstanceOf(BatchError);
  });
});

describe("Delivery outcomes", () => {
  it("records a delivery with full COD, holding the cash with the driver and posting nothing", async () => {
    const [o] = await inWarehouse(1);
    await loaded([o!], driverA);
    const r = await act(driverA, o!.id, "DELIVERED", { codCollected: "50" });
    expect(r).toMatchObject({ replay: false, codDiscrepancy: false });
    const d = await db.order.findUniqueOrThrow({ where: { id: o!.id } });
    expect(d).toMatchObject({ status: "DELIVERED", custody: "DELIVERED_TO_RECIPIENT", custodyHolderId: null, codStatus: "HELD_BY_DRIVER" });
    expect(d.codCollected?.toString()).toBe("50");
    expect(await db.ledgerLine.count()).toBe(0);
    // Delivered twice: refused.
    await expect(act(driverA, o!.id, "DELIVERED", { codCollected: "50" })).rejects.toThrow();
  });

  it("replays a retried action instead of recording it twice", async () => {
    const [o] = await inWarehouse(1);
    await loaded([o!], driverA);
    const id = randomUUID();
    const first = await recordOutcome(driverA, { orderId: o!.id, outcome: "FAILED", reason: "Customer not answering", clientActionId: id });
    const again = await recordOutcome(driverA, { orderId: o!.id, outcome: "FAILED", reason: "Customer not answering", clientActionId: id });
    expect(again).toMatchObject({ attemptId: first.attemptId, replay: true });
    expect(await db.deliveryAttempt.count()).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: o!.id } })).attemptCount).toBe(1);
    await expect(recordOutcome(driverA, { orderId: o!.id, outcome: "POSTPONED", reason: "x", postponedUntil: "2099-01-01", clientActionId: id })).rejects.toBeInstanceOf(DeliveryError);
  });

  it("requires a reason when the collected COD differs and flags the discrepancy", async () => {
    const [o] = await inWarehouse(1);
    await loaded([o!], driverA);
    await expect(act(driverA, o!.id, "DELIVERED", { codCollected: "45" })).rejects.toBeInstanceOf(DeliveryError);
    await expect(act(driverA, o!.id, "DELIVERED", { codCollected: "45.555" })).rejects.toBeInstanceOf(DeliveryError);
    const r = await act(driverA, o!.id, "DELIVERED", { codCollected: "45", reason: "Customer paid less" });
    expect(r.codDiscrepancy).toBe(true);
    const d = await db.order.findUniqueOrThrow({ where: { id: o!.id } });
    expect(d.codDiscrepancy).toBe(true);
    expect(d.codAmount.toString()).toBe("50"); // expected COD never changes
  });

  it("handles a failed attempt, then a postponement, then a successful retry", async () => {
    const [o] = await inWarehouse(1);
    await loaded([o!], driverA);
    await act(driverA, o!.id, "FAILED", { reason: "Customer not available" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o!.id } })).status).toBe("ATTEMPTED");
    await expect(act(driverA, o!.id, "POSTPONED", { reason: "Customer asked to come later", postponedUntil: "2001-01-01" })).rejects.toBeInstanceOf(DeliveryError);
    await act(driverA, o!.id, "POSTPONED", { reason: "Customer asked to come later", postponedUntil: "2099-01-01" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o!.id } })).status).toBe("POSTPONED");
    await act(driverA, o!.id, "DELIVERED", { codCollected: "50.00" });
    const d = await db.order.findUniqueOrThrow({ where: { id: o!.id } });
    expect(d).toMatchObject({ status: "DELIVERED", attemptCount: 1, postponedUntil: null });
    expect(await db.deliveryAttempt.count({ where: { orderId: o!.id } })).toBe(3);
  });

  it("only lets the driver holding the package act; Ops may record on behalf with a note", async () => {
    const [o] = await inWarehouse(1);
    await loaded([o!], driverA);
    await expect(act(driverB, o!.id, "DELIVERED", { codCollected: "50" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(act(dataEntry, o!.id, "DELIVERED", { codCollected: "50" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(act(ops, o!.id, "FAILED", { reason: "Customer not answering" })).rejects.toBeInstanceOf(DeliveryError);
    await act(ops, o!.id, "FAILED", { reason: "Customer not answering", note: "Driver called the office" });
    const at = await db.deliveryAttempt.findFirstOrThrow({ where: { orderId: o!.id } });
    expect(at).toMatchObject({ driverId: driverA.id, recordedById: ops.id });
  });
});

describe("Cancellations and returns", () => {
  it("driver requests, Ops confirms, the return is checked in and handed back to the merchant", async () => {
    const orders = await inWarehouse(3);
    await loaded(orders, driverA);
    await act(driverA, orders[0]!.id, "CANCEL_REQUESTED", { reason: "Customer refused the package" });
    await expect(act(driverA, orders[0]!.id, "CANCEL_REQUESTED", { reason: "Customer refused the package" })).rejects.toBeInstanceOf(DeliveryError);
    await expect(cancelOrder(driverA, { orderId: orders[0]!.id, reason: "x refused" })).rejects.toBeInstanceOf(ForbiddenError);
    await cancelOrder(ops, { orderId: orders[0]!.id, reason: "Customer refused" });
    await act(driverA, orders[1]!.id, "FAILED", { reason: "Customer not answering" });

    const c = await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } });
    expect(c).toMatchObject({ status: "CANCELLED", returnStage: "RETURN_PENDING", custody: "WITH_DRIVER", codStatus: "NOT_APPLICABLE", cancelRequestedAt: null, merchantFinStatus: "NOT_ELIGIBLE" });

    // Check-in: expects everything the driver still holds (3), receives 2, one goes missing.
    const rr = await createReturnReceipt(wh, { driverId: driverA.id });
    expect(rr.expected).toBe(3);
    expect((await scan(wh, rr.id, orders[0]!.barcode)).result).toBe("OK");
    expect((await scan(wh, rr.id, orders[1]!.barcode)).result).toBe("OK");
    await expect(closeReturnReceipt(wh, rr.id, {})).rejects.toBeInstanceOf(BatchError);
    expect(await closeReturnReceipt(wh, rr.id, { note: "Driver says it fell out of the van" })).toMatchObject({ received: 2, missing: 1, kept: 0 });

    const after = await db.order.findMany({ where: { id: { in: orders.map((o) => o.id) } }, orderBy: { trackingCode: "asc" } });
    expect(after[0]).toMatchObject({ custody: "AT_WAREHOUSE", returnStage: "RECEIVED_AT_WAREHOUSE", status: "CANCELLED" });
    expect(after[1]).toMatchObject({ custody: "AT_WAREHOUSE", status: "IN_WAREHOUSE" }); // ready for re-dispatch
    expect(after[2]).toMatchObject({ custody: "MISSING", custodyHolderId: driverA.id }); // missing return, last holder kept

    // Merchant handover: wrong merchant and non-cancelled packages are refused.
    const [foreign] = await inWarehouse(1, other.id);
    const mr = await createMerchantReturn(ops, { merchantId: merchant.id, assigneeId: pickup.id });
    expect(mr.expected).toBe(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } })).returnStage).toBe("READY_FOR_MERCHANT");
    await expect(scan(driverA, mr.id, orders[0]!.barcode)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await scan(pickup, mr.id, foreign!.barcode)).result).toBe("WRONG_MERCHANT");
    expect((await scan(pickup, mr.id, orders[1]!.barcode)).result).toBe("INVALID_STATE");
    expect((await scan(pickup, mr.id, orders[0]!.barcode)).result).toBe("OK");
    expect(await closeMerchantReturn(pickup, mr.id)).toMatchObject({ status: "CLOSED", handed: 1 });
    const back = await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } });
    expect(back).toMatchObject({ custody: "RETURNED_TO_MERCHANT", returnStage: "RETURNED_TO_MERCHANT" });
    expect(back.returnedAt).not.toBeNull();
    expect(await custodyIntegrity()).toMatchObject({ ok: true });
    expect(await db.ledgerLine.count()).toBe(0);
  });

  it("lets operations approve that a driver keeps postponed packages, but never cancelled ones", async () => {
    const orders = await inWarehouse(2);
    await loaded(orders, driverA);
    await act(driverA, orders[0]!.id, "POSTPONED", { reason: "Customer asked to come later", postponedUntil: "2099-01-01" });
    await cancelOrder(ops, { orderId: orders[1]!.id, reason: "Merchant asked to cancel" });
    const rr = await createReturnReceipt(wh, { driverId: driverA.id });
    const r = await closeReturnReceipt(ops, rr.id, { note: "Approved: deliver first thing tomorrow", keepWithDriver: true });
    expect(r).toMatchObject({ kept: 1, missing: 1 });
    expect((await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } })).custody).toBe("WITH_DRIVER");
    expect((await db.order.findUniqueOrThrow({ where: { id: orders[1]!.id } })).custody).toBe("MISSING");
  });

  it("declines a cancellation request without changing the order", async () => {
    const [o] = await inWarehouse(1);
    await loaded([o!], driverA);
    await act(driverA, o!.id, "CANCEL_REQUESTED", { reason: "Customer cancelled the order" });
    await rejectCancelRequest(ops, { orderId: o!.id, reason: "Merchant confirmed the customer still wants it" });
    const d = await db.order.findUniqueOrThrow({ where: { id: o!.id } });
    expect(d).toMatchObject({ status: "OUT_FOR_DELIVERY", cancelRequestedAt: null });
  });

  it("cancels a package still in the warehouse, removing it from its dispatch run", async () => {
    const [o] = await inWarehouse(1);
    const run = await assignToDriver(ops, { driverId: driverA.id, orderIds: [o!.id] });
    await cancelOrder(ops, { orderId: o!.id, reason: "Merchant asked to cancel" });
    const d = await db.order.findUniqueOrThrow({ where: { id: o!.id } });
    expect(d).toMatchObject({ returnStage: "RECEIVED_AT_WAREHOUSE", assignedBatchId: null, custody: "AT_WAREHOUSE" });
    expect((await scan(wh, run.batchId, o!.barcode)).result).toBe("INVALID_STATE");
  });

  it("flags an already-advanced order for an adjustment without reversing anything", async () => {
    const [o] = await inWarehouse(1);
    await loaded([o!], driverA);
    // Simulates an advance paid in Phase 5 (state only).
    await db.order.update({ where: { id: o!.id }, data: { merchantFinStatus: "ADVANCE_PAID" } });
    await cancelOrder(ops, { orderId: o!.id, reason: "Customer refused" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o!.id } })).merchantFinStatus).toBe("ADJUSTMENT_PENDING");
    expect(await db.journalEntry.count()).toBe(0);
  });

  it("refuses to cancel a delivered or uncollected order", async () => {
    const [o, p] = await inWarehouse(2);
    await loaded([o!], driverA);
    await act(driverA, o!.id, "DELIVERED", { codCollected: "50" });
    await expect(cancelOrder(ops, { orderId: o!.id, reason: "late request" })).rejects.toBeInstanceOf(DeliveryError);
    const [r] = await makeOrders(1, { merchantId: merchant.id, zoneId: zone.id, createdById: dataEntry.id });
    await expect(cancelOrder(ops, { orderId: r!.id, reason: "not collected" })).rejects.toThrow(/void it instead/);
    await expect(cancelOrder(accountant, { orderId: p!.id, reason: "no rights" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("Correcting a delivery recorded by mistake", () => {
  it("puts the package back with the driver and un-counts the cash, before settlement only", async () => {
    const orders = await inWarehouse(2, merchant.id, { cod: "60" });
    await loaded(orders, driverA);
    const [a, b] = orders;
    await act(driverA, a!.id, "DELIVERED", { codCollected: "55", reason: "Customer paid less" });
    await act(driverA, b!.id, "DELIVERED", { codCollected: "60" });

    // Only operations managers / super admins, with a reason.
    await expect(correctDelivery(driverA, { orderId: a!.id, reason: "wrong one" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(correctDelivery(accountant, { orderId: a!.id, reason: "wrong one" })).rejects.toBeInstanceOf(ForbiddenError);
    await correctDelivery(ops, { orderId: a!.id, reason: "Driver tapped the wrong package" });
    const o = await db.order.findUniqueOrThrow({ where: { id: a!.id } });
    expect(o).toMatchObject({ status: "OUT_FOR_DELIVERY", custody: "WITH_DRIVER", custodyHolderId: driverA.id, codStatus: "NOT_COLLECTED", codCollected: null, codDiscrepancy: false, deliveredAt: null });
    expect(await db.deliveryAttempt.count({ where: { orderId: a!.id, outcome: "DELIVERED" } })).toBe(1); // history kept
    expect(await db.auditLog.count({ where: { action: "delivery.correct", entityId: a!.id } })).toBe(1);
    await expect(correctDelivery(ops, { orderId: a!.id, reason: "again" })).rejects.toThrow(/Only a delivered order/);

    // The driver can now record the real outcome.
    await act(driverA, a!.id, "DELIVERED", { codCollected: "60" });
    expect((await db.order.findUniqueOrThrow({ where: { id: a!.id } })).codStatus).toBe("HELD_BY_DRIVER");

    // Once the cash is in a settlement, the delivery can no longer be undone here.
    await openSettlement(accountant, { driverId: driverA.id, currency: "USD" });
    await expect(correctDelivery(ops, { orderId: b!.id, reason: "too late" })).rejects.toThrow(/void that settlement first/);
    expect(await custodyIntegrity()).toMatchObject({ ok: true });
  });
});
