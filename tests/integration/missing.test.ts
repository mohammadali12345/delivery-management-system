// Supervisor resolution of missing packages (found / lost), against real PostgreSQL.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/auth/guard";
import { recordScan } from "@/server/modules/scanning/engine";
import { closePickupBatch, closeReceipt, createPickupBatch, createReceipt } from "@/server/modules/batches/service";
import { assignToDriver, closeDispatchRun } from "@/server/modules/dispatch/service";
import { cancelOrder } from "@/server/modules/delivery/service";
import { closeReturnReceipt, createReturnReceipt } from "@/server/modules/returns/service";
import { createAdvanceDraft } from "@/server/modules/finance/advances";
import { markFound, markLost, MissingError } from "@/server/modules/missing/service";
import { custodyIntegrity } from "@/server/modules/custody/queries";
import { merchantTracking } from "@/domain/merchant-tracking";
import { asActor, makeMerchant, makeOrders, makeUser, makeZone, resetDb, type TestActor } from "../helpers";

let ops: TestActor, admin: TestActor, pickup: TestActor, wh: TestActor, driver: TestActor, dataEntry: TestActor, accountant: TestActor;
let merchant: { id: string }, zone: { id: string };

const scan = (a: TestActor, batchId: string, code: string) => recordScan(a, { batchId, code, clientScanId: randomUUID() });

/** Picks up `n` orders and receives all but the last `missing` → those become MISSING (held by the pickup employee). */
async function receiveWithMissing(n: number, missing: number) {
  const orders = await makeOrders(n, { merchantId: merchant.id, zoneId: zone.id, createdById: dataEntry.id });
  const pk = await createPickupBatch(ops, { merchantId: merchant.id, assigneeId: pickup.id });
  for (const o of orders) await scan(pickup, pk.id, o.barcode);
  await closePickupBatch(pickup, pk.id, {});
  const wr = await createReceipt(wh, { pickupBatchIds: [pk.id] });
  for (const o of orders.slice(0, n - missing)) await scan(wh, wr.id, o.barcode);
  await closeReceipt(wh, wr.id, { note: "Not in the van" });
  return orders;
}

/** Loads received orders on the driver, then checks the driver in without the last `missing` → MISSING held by the driver. */
async function lostByDriver(orders: { id: string; barcode: string }[], missing: number) {
  const run = await assignToDriver(ops, { driverId: driver.id, orderIds: orders.map((o) => o.id) });
  for (const o of orders) await scan(wh, run.batchId, o.barcode);
  await closeDispatchRun(wh, run.batchId);
  const rr = await createReturnReceipt(wh, { driverId: driver.id });
  for (const o of orders.slice(0, orders.length - missing)) await scan(wh, rr.id, o.barcode);
  await closeReturnReceipt(wh, rr.id, { note: "Driver cannot find it" });
}

beforeEach(async () => {
  await resetDb();
  ops = asActor(await makeUser("OPS_MANAGER"));
  admin = asActor(await makeUser("SUPER_ADMIN"));
  pickup = asActor(await makeUser("PICKUP"));
  wh = asActor(await makeUser("WAREHOUSE"));
  driver = asActor(await makeUser("DRIVER"));
  dataEntry = asActor(await makeUser("DATA_ENTRY"));
  accountant = asActor(await makeUser("ACCOUNTANT"));
  merchant = await makeMerchant("MIS");
  zone = await makeZone();
});

describe("Missing packages — supervisor resolution", () => {
  it("marks a package missing at receipt as found: in the warehouse, eligible, audited", async () => {
    const orders = await receiveWithMissing(3, 1);
    const m = orders[2]!;
    expect((await db.order.findUniqueOrThrow({ where: { id: m.id } })).custody).toBe("MISSING");

    await expect(markFound(ops, { orderId: m.id, reason: "x" })).rejects.toThrow(); // reason required
    await markFound(ops, { orderId: m.id, reason: "Found under the receiving table" });
    const o = await db.order.findUniqueOrThrow({ where: { id: m.id } });
    expect(o).toMatchObject({ custody: "AT_WAREHOUSE", custodyHolderId: null, status: "IN_WAREHOUSE", merchantFinStatus: "ELIGIBLE" });
    expect(o.receivedAt).not.toBeNull();
    expect(await db.custodyEvent.count({ where: { orderId: m.id, fromCustody: "MISSING", toCustody: "AT_WAREHOUSE", actorId: ops.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "missing.found", entityId: m.id, actorId: ops.id } })).toBe(1);
    // A second decision is refused: it is no longer missing.
    await expect(markFound(ops, { orderId: m.id, reason: "again please" })).rejects.toBeInstanceOf(MissingError);
    await expect(markLost(ops, { orderId: m.id, reason: "changed mind" })).rejects.toBeInstanceOf(MissingError);
    expect(await custodyIntegrity()).toMatchObject({ ok: true });
  });

  it("declares a package lost: terminal, still attributed to the last holder, out of every queue", async () => {
    const orders = await receiveWithMissing(2, 1);
    const m = orders[1]!;
    await markLost(admin, { orderId: m.id, reason: "Searched warehouse and van for a week" });
    const o = await db.order.findUniqueOrThrow({ where: { id: m.id } });
    expect(o).toMatchObject({ custody: "LOST", status: "LOST", custodyHolderId: pickup.id, codStatus: "NOT_APPLICABLE", merchantFinStatus: "NOT_ELIGIBLE" });
    expect(await db.order.count({ where: { custody: "MISSING" } })).toBe(0);
    await expect(markFound(ops, { orderId: m.id, reason: "it turned up" })).rejects.toBeInstanceOf(MissingError);
    // Scanning a lost package is refused: lost is final.
    const wr = await createReceipt(wh, { pickupBatchIds: [] });
    expect((await scan(wh, wr.id, o.barcode)).result).toBe("INVALID_STATE");
    expect((await db.order.findUniqueOrThrow({ where: { id: m.id } })).custody).toBe("LOST");
    // Merchant sees a plain-language step, never the staff reason.
    const events = await db.orderEvent.findMany({ where: { orderId: m.id }, orderBy: { createdAt: "asc" } });
    const steps = merchantTracking(events).map((s) => s.title);
    expect(steps).toContain("Declared lost — our team will contact you");
    expect(JSON.stringify(steps)).not.toContain("Searched");
    expect(await custodyIntegrity()).toMatchObject({ ok: true });
  });

  it("only operations managers and super admins may resolve; nobody else", async () => {
    const orders = await receiveWithMissing(1, 1);
    for (const a of [wh, accountant, dataEntry, pickup, driver]) {
      await expect(markFound(a, { orderId: orders[0]!.id, reason: "found it here" })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(markLost(a, { orderId: orders[0]!.id, reason: "lost forever" })).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect((await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } })).custody).toBe("MISSING");
  });

  it("driver-side missing package: found goes back to stock; lost leaves a draft advance and stays on the driver", async () => {
    const orders = await receiveWithMissing(3, 0);
    // All three are in a draft advance (a calculation only — nothing posted).
    const draft = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" });
    await lostByDriver(orders, 2);
    const [, a, b] = orders;
    expect((await db.order.findUniqueOrThrow({ where: { id: a!.id } })).custody).toBe("MISSING");

    await markFound(ops, { orderId: a!.id, reason: "Driver brought it next morning, scanner broken" });
    expect(await db.order.findUniqueOrThrow({ where: { id: a!.id } })).toMatchObject({ custody: "AT_WAREHOUSE", status: "IN_WAREHOUSE", assignedBatchId: null, merchantFinStatus: "IN_ADVANCE_DRAFT" });

    await markLost(ops, { orderId: b!.id, reason: "Driver reports it stolen from the van" });
    const lost = await db.order.findUniqueOrThrow({ where: { id: b!.id } });
    expect(lost).toMatchObject({ status: "LOST", custody: "LOST", custodyHolderId: driver.id, merchantFinStatus: "NOT_ELIGIBLE" });
    expect(await db.merchantAdvanceItem.count({ where: { advanceId: draft.id, orderId: b!.id, active: true } })).toBe(0);
    expect(await custodyIntegrity()).toMatchObject({ ok: true });
  });

  it("a cancelled return that went missing is found back onto the returns shelf", async () => {
    const orders = await receiveWithMissing(1, 0);
    const o = orders[0]!;
    const run = await assignToDriver(ops, { driverId: driver.id, orderIds: [o.id] });
    await scan(wh, run.batchId, o.barcode);
    await closeDispatchRun(wh, run.batchId);
    await cancelOrder(ops, { orderId: o.id, reason: "Customer refused" });
    const rr = await createReturnReceipt(wh, { driverId: driver.id });
    await closeReturnReceipt(wh, rr.id, { note: "Not brought back" });
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).custody).toBe("MISSING");
    await markFound(ops, { orderId: o.id, reason: "Found in the returns cage" });
    expect(await db.order.findUniqueOrThrow({ where: { id: o.id } })).toMatchObject({ status: "CANCELLED", custody: "AT_WAREHOUSE", returnStage: "RECEIVED_AT_WAREHOUSE" });
  });

  it("two supervisors deciding at the same time: exactly one decision wins", async () => {
    const orders = await receiveWithMissing(1, 1);
    const r = await Promise.allSettled([
      markFound(ops, { orderId: orders[0]!.id, reason: "found on shelf" }),
      markLost(admin, { orderId: orders[0]!.id, reason: "declared lost" }),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await db.custodyEvent.count({ where: { orderId: orders[0]!.id, fromCustody: "MISSING" } })).toBe(1);
    expect(await custodyIntegrity()).toMatchObject({ ok: true });
  });
});
