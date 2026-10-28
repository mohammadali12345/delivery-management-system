// Pickup → warehouse workflow scenarios A–G against real PostgreSQL.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, type Actor } from "@/server/auth/guard";
import { recordScan, ScanError } from "@/server/modules/scanning/engine";
import { BatchError, closePickupBatch, closeReceipt, createPickupBatch, createReceipt } from "@/server/modules/batches/service";
import { custodyIntegrity } from "@/server/modules/custody/queries";
import { makeMerchant, makeUser, makeZone, resetDb } from "../helpers";

const actor = (u: { id: string; name: string; email: string; role: Actor["role"]; merchantId: string | null }): Actor => ({
  id: u.id, name: u.name, email: u.email, role: u.role, merchantId: u.merchantId, merchantName: null,
});

let ops: Actor, pickupA: Actor, pickupB: Actor, wh1: Actor, wh2: Actor, dataEntry: Actor, driver: Actor;
let merchantA: { id: string }, merchantB: { id: string }, zone: { id: string };
let seq = 0;

/** Registers orders directly (with their initial custody event), like createOrder does. */
async function makeOrders(merchantId: string, n: number, barcode: (i: number) => string = (i) => `${merchantId.slice(-4)}-${i}`) {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const o = await db.order.create({
      data: {
        trackingCode: `DL-T${String(++seq).padStart(5, "0")}`, merchantId, barcode: barcode(i), customerName: `Recipient ${i}`,
        phone: "+9613123456", address: "Bldg 1", zoneId: zone.id, codAmount: "50.00", currency: "USD", deliveryFee: "5.00",
        feeSource: "GLOBAL", createdById: dataEntry.id,
      },
    });
    await db.custodyEvent.create({ data: { orderId: o.id, toCustody: "AT_MERCHANT", actorId: dataEntry.id, reason: "Registered" } });
    ids.push(o.id);
  }
  return db.order.findMany({ where: { id: { in: ids } }, orderBy: { trackingCode: "asc" } });
}

const scan = (a: Actor, batchId: string, code: string, clientScanId: string = randomUUID()) => recordScan(a, { batchId, code, clientScanId });

beforeEach(async () => {
  await resetDb();
  ops = actor(await makeUser("OPS_MANAGER"));
  pickupA = actor(await makeUser("PICKUP"));
  pickupB = actor(await makeUser("PICKUP"));
  wh1 = actor(await makeUser("WAREHOUSE"));
  wh2 = actor(await makeUser("WAREHOUSE"));
  dataEntry = actor(await makeUser("DATA_ENTRY"));
  driver = actor(await makeUser("DRIVER"));
  merchantA = await makeMerchant("AAA");
  merchantB = await makeMerchant("BBB");
  zone = await makeZone();
});

describe("Scenario A — pickup of 98 out of 100 registered orders", () => {
  it("records 98 collections, reports 2 missing and closes correctly", async () => {
    const orders = await makeOrders(merchantA.id, 100);
    const batch = await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupA.id });
    expect(batch.expected).toBe(100);

    for (const o of orders.slice(0, 98)) {
      const r = await scan(pickupA, batch.id, o.barcode);
      expect(r.result).toBe("OK");
    }
    const last = await scan(pickupA, batch.id, orders[0]!.barcode);
    expect(last.result).toBe("DUPLICATE");
    expect(last.progress).toMatchObject({ expected: 100, scanned: 98, pending: 2, missing: 0 });

    // Closing with unscanned items requires a confirmation note.
    await expect(closePickupBatch(pickupA, batch.id, {})).rejects.toBeInstanceOf(BatchError);
    const closed = await closePickupBatch(pickupA, batch.id, { note: "Merchant could not find two parcels" });
    expect(closed).toMatchObject({ status: "CLOSED", collected: 98, notCollected: 2 });

    const picked = await db.order.findMany({ where: { id: { in: orders.slice(0, 98).map((o) => o.id) } } });
    expect(picked.every((o) => o.status === "PICKED_UP" && o.custody === "WITH_PICKUP_AGENT" && o.custodyHolderId === pickupA.id && o.pickupAgentId === pickupA.id)).toBe(true);
    // R12: a pickup scan never makes an order eligible for a merchant advance.
    expect(picked.every((o) => o.merchantFinStatus === "NOT_ELIGIBLE")).toBe(true);

    const left = await db.order.findMany({ where: { id: { in: orders.slice(98).map((o) => o.id) } } });
    expect(left.every((o) => o.status === "REGISTERED" && o.custody === "AT_MERCHANT" && o.custodyHolderId === null)).toBe(true);
    expect(await db.batchItem.count({ where: { batchId: batch.id, result: "MISSING" } })).toBe(2);
    expect(await db.scanEvent.count({ where: { batchId: batch.id } })).toBe(99);

    // A closed batch accepts no more scans, and the next pickup expects only the two left behind.
    await expect(scan(pickupA, batch.id, orders[99]!.barcode)).rejects.toBeInstanceOf(ScanError);
    const next = await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupB.id });
    expect(next.expected).toBe(2);
  });

  it("allows only one open pickup batch per merchant", async () => {
    await makeOrders(merchantA.id, 3);
    await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupA.id });
    await expect(createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupB.id })).rejects.toThrow(/already has an open pickup batch/);
    const racing = await Promise.allSettled([
      createPickupBatch(ops, { merchantId: merchantB.id, assigneeId: pickupA.id }),
      createPickupBatch(ops, { merchantId: merchantB.id, assigneeId: pickupB.id }),
    ]);
    expect(racing.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.batch.count({ where: { merchantId: merchantB.id, status: "OPEN" } })).toBe(1);
  });

  it("logs unknown and wrong-merchant codes without moving anything", async () => {
    await makeOrders(merchantA.id, 1);
    await makeOrders(merchantB.id, 1, () => "ONLY-B-1");
    const batch = await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupA.id });
    expect((await scan(pickupA, batch.id, "NEVER-SEEN")).result).toBe("UNKNOWN");
    expect((await scan(pickupA, batch.id, "ONLY-B-1")).result).toBe("WRONG_MERCHANT");
    expect(await db.order.count({ where: { custody: { not: "AT_MERCHANT" } } })).toBe(0);
    expect(await db.scanEvent.count({ where: { batchId: batch.id } })).toBe(2);
  });
});

describe("Scenario B — warehouse receives 97 of 98", () => {
  it("receives verified packages, flags the missing one and inventory reflects only verified packages", async () => {
    const orders = await makeOrders(merchantA.id, 100);
    const pickup = await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupA.id });
    for (const o of orders.slice(0, 98)) await scan(pickupA, pickup.id, o.barcode);
    await closePickupBatch(pickupA, pickup.id, { note: "two not ready" });

    // An open pickup batch cannot be received; a closed one can, once.
    const receipt = await createReceipt(wh1, { pickupBatchIds: [pickup.id] });
    expect(receipt.expected).toBe(98);
    await expect(createReceipt(wh2, { pickupBatchIds: [pickup.id] })).rejects.toThrow(/already being received/);

    for (const o of orders.slice(0, 97)) expect((await scan(wh1, receipt.id, o.barcode)).result).toBe("OK");
    // A package never picked up is rejected at the warehouse.
    expect((await scan(wh1, receipt.id, orders[99]!.barcode)).result).toBe("INVALID_STATE");

    await expect(closeReceipt(wh1, receipt.id, {})).rejects.toBeInstanceOf(BatchError);
    expect(await closeReceipt(wh1, receipt.id, { note: "Driver says it fell behind the seat" })).toEqual({ received: 97, missing: 1 });

    expect(await db.order.count({ where: { custody: "AT_WAREHOUSE" } })).toBe(97);
    expect(await db.order.count({ where: { status: "IN_WAREHOUSE", merchantFinStatus: "ELIGIBLE", receivedAt: { not: null } } })).toBe(97);
    const lost = await db.order.findUniqueOrThrow({ where: { id: orders[97]!.id } });
    expect(lost).toMatchObject({ custody: "MISSING", status: "PICKED_UP", custodyHolderId: pickupA.id, merchantFinStatus: "NOT_ELIGIBLE" });

    // Found later: an exceptions receipt accepts it and it becomes verified inventory.
    const exceptions = await createReceipt(wh2, { pickupBatchIds: [] });
    const found = await scan(wh2, exceptions.id, lost.barcode);
    expect(found.result).toBe("NOT_EXPECTED");
    expect(found.message).toMatch(/found/i);
    expect(await db.order.count({ where: { custody: "AT_WAREHOUSE" } })).toBe(98);

    // No money moved anywhere in this workflow.
    expect(await db.journalEntry.count()).toBe(0);
  });
});

describe("Scenario C — the same barcode scanned twice", () => {
  it("records a duplicate without a second custody movement, and replays retried requests", async () => {
    const [o] = await makeOrders(merchantA.id, 1);
    const batch = await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupA.id });
    const first = await scan(pickupA, batch.id, o!.barcode, "retry-test-0001");
    const retried = await scan(pickupA, batch.id, o!.barcode, "retry-test-0001");
    const second = await scan(pickupA, batch.id, o!.barcode);

    expect(first.result).toBe("OK");
    expect(retried).toMatchObject({ scanId: first.scanId, result: "OK", replay: true });
    expect(second.result).toBe("DUPLICATE");
    expect(await db.scanEvent.count({ where: { orderId: o!.id } })).toBe(2);
    expect(await db.custodyEvent.count({ where: { orderId: o!.id } })).toBe(2); // registered + one pickup
    await expect(scan(pickupA, batch.id, "SOMETHING-ELSE", "retry-test-0001")).rejects.toThrow(/different code/);
  });
});

describe("Scenario D — simultaneous scans of the same package", () => {
  it("lets exactly one of many concurrent pickup scans move custody", async () => {
    const [o] = await makeOrders(merchantA.id, 1);
    const batch = await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupA.id });
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => scan(i % 2 ? ops : pickupA, batch.id, o!.barcode)));
    expect(results.filter((r) => r.result === "OK")).toHaveLength(1);
    expect(results.filter((r) => r.result === "DUPLICATE")).toHaveLength(9);
    expect(await db.custodyEvent.count({ where: { orderId: o!.id, toCustody: "WITH_PICKUP_AGENT" } })).toBe(1);
  });

  it("lets exactly one of two warehouse employees receive the same package", async () => {
    const [o] = await makeOrders(merchantA.id, 1);
    const pickup = await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupA.id });
    await scan(pickupA, pickup.id, o!.barcode);
    await closePickupBatch(pickupA, pickup.id, {});
    const r1 = await createReceipt(wh1, { pickupBatchIds: [pickup.id] });
    const r2 = await createReceipt(wh2, { pickupBatchIds: [] });
    const results = await Promise.all([scan(wh1, r1.id, o!.barcode), scan(wh2, r2.id, o!.barcode), scan(wh1, r1.id, o!.barcode), scan(wh2, r2.id, o!.barcode)]);
    expect(results.filter((r) => r.result === "OK" || r.result === "NOT_EXPECTED")).toHaveLength(1);
    expect(await db.custodyEvent.count({ where: { orderId: o!.id, toCustody: "AT_WAREHOUSE" } })).toBe(1);
  });

  it("database refuses custody changes that bypass the custody service", async () => {
    const [o] = await makeOrders(merchantA.id, 1);
    await expect(db.order.update({ where: { id: o!.id }, data: { custody: "WITH_PICKUP_AGENT" } })).rejects.toThrow(/without a custody event/);
    // Even with an event, a transition the state machine forbids is refused.
    await expect(
      db.$transaction(async (tx) => {
        await tx.custodyEvent.create({ data: { orderId: o!.id, fromCustody: "AT_MERCHANT", toCustody: "DELIVERED_TO_RECIPIENT", actorId: ops.id, reason: "x" } });
        await tx.order.update({ where: { id: o!.id }, data: { custody: "DELIVERED_TO_RECIPIENT" } });
      }),
    ).rejects.toThrow(/not allowed/);
    await expect(db.custodyEvent.deleteMany({ where: { orderId: o!.id } })).rejects.toThrow(/append-only/);
    expect((await db.order.findUniqueOrThrow({ where: { id: o!.id } })).custody).toBe("AT_MERCHANT");
  });
});

describe("Scenario E — two merchants use the same external barcode", () => {
  it("never assigns a scan to the wrong merchant", async () => {
    const shared = (i: number) => `SHARED-${i}`;
    const [a7, a8] = await makeOrders(merchantA.id, 2, shared);
    const [b7, b8] = await makeOrders(merchantB.id, 2, shared);

    // Pickup at B resolves only within B; A's identical barcode is untouched.
    const pickB = await createPickupBatch(ops, { merchantId: merchantB.id, assigneeId: pickupB.id });
    expect((await scan(pickupB, pickB.id, "SHARED-0")).order?.id).toBe(b7!.id);
    expect((await db.order.findUniqueOrThrow({ where: { id: a7!.id } })).custody).toBe("AT_MERCHANT");
    await scan(pickupB, pickB.id, "SHARED-1");
    await closePickupBatch(pickupB, pickB.id, {});

    const pickA = await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupA.id });
    expect((await scan(pickupA, pickA.id, "SHARED-0")).order?.id).toBe(a7!.id);
    await scan(pickupA, pickA.id, "SHARED-1");
    await closePickupBatch(pickupA, pickA.id, {});

    // Each receipt resolves the shared code to the order it expects.
    const recA = await createReceipt(wh1, { pickupBatchIds: [pickA.id] });
    const recB = await createReceipt(wh2, { pickupBatchIds: [pickB.id] });
    expect((await scan(wh1, recA.id, "SHARED-0")).order?.id).toBe(a7!.id);
    expect((await scan(wh2, recB.id, "SHARED-0")).order?.id).toBe(b7!.id);

    // A receipt that expects neither refuses to guess; the tracking code resolves it.
    const exceptions = await createReceipt(wh1, { pickupBatchIds: [] });
    const amb = await scan(wh1, exceptions.id, "SHARED-1");
    expect(amb.result).toBe("AMBIGUOUS");
    expect(await db.order.count({ where: { id: { in: [a8!.id, b8!.id] }, custody: "WITH_PICKUP_AGENT" } })).toBe(2);
    expect(await scan(wh1, exceptions.id, b8!.trackingCode.toLowerCase())).toMatchObject({ result: "NOT_EXPECTED", order: { id: b8!.id } });
    expect((await db.order.findUniqueOrThrow({ where: { id: a8!.id } })).custody).toBe("WITH_PICKUP_AGENT");
  });
});

describe("Scenario F — unauthorised scans are rejected by the backend", () => {
  it("rejects warehouse scans by non-warehouse roles and pickup scans into someone else's batch", async () => {
    const [o] = await makeOrders(merchantA.id, 1);
    const pickup = await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupA.id });
    await expect(scan(pickupB, pickup.id, o!.barcode)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(scan(dataEntry, pickup.id, o!.barcode)).rejects.toBeInstanceOf(ForbiddenError);
    await scan(pickupA, pickup.id, o!.barcode);
    await closePickupBatch(pickupA, pickup.id, {});

    await expect(createReceipt(pickupA, { pickupBatchIds: [pickup.id] })).rejects.toBeInstanceOf(ForbiddenError);
    const receipt = await createReceipt(wh1, { pickupBatchIds: [pickup.id] });
    for (const who of [pickupA, dataEntry, driver]) {
      await expect(scan(who, receipt.id, o!.barcode)).rejects.toBeInstanceOf(ForbiddenError);
    }
    await expect(createPickupBatch(pickupA, { merchantId: merchantB.id, assigneeId: pickupB.id })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(closeReceipt(pickupA, receipt.id, {})).rejects.toBeInstanceOf(ForbiddenError);

    expect(await db.scanEvent.count({ where: { batchId: receipt.id } })).toBe(0);
    expect((await db.order.findUniqueOrThrow({ where: { id: o!.id } })).custody).toBe("WITH_PICKUP_AGENT");
  });
});

describe("Scenario G — status and custody history stay consistent", () => {
  it("keeps every order's latest custody event equal to its custody, and status compatible", async () => {
    const orders = await makeOrders(merchantA.id, 12);
    const pickup = await createPickupBatch(ops, { merchantId: merchantA.id, assigneeId: pickupA.id });
    for (const o of orders.slice(0, 10)) await scan(pickupA, pickup.id, o.barcode);
    await closePickupBatch(pickupA, pickup.id, { note: "two left" });
    const receipt = await createReceipt(wh1, { pickupBatchIds: [pickup.id] });
    for (const o of orders.slice(0, 8)) await scan(wh1, receipt.id, o.barcode);
    await closeReceipt(wh1, receipt.id, { note: "two missing" });

    expect(await custodyIntegrity()).toEqual({ total: 12, withoutHistory: 0, historyMismatch: 0, statusMismatch: 0, ok: true });
    const counts = await db.order.groupBy({ by: ["status", "custody"], _count: true });
    expect(counts.map((c) => [c.status, c.custody, c._count]).sort()).toEqual(
      [["IN_WAREHOUSE", "AT_WAREHOUSE", 8], ["PICKED_UP", "MISSING", 2], ["REGISTERED", "AT_MERCHANT", 2]].sort(),
    );
    // Timeline: every custody event has a matching timeline entry for that order.
    const moved = await db.custodyEvent.count({ where: { fromCustody: { not: null } } });
    expect(await db.orderEvent.count({ where: { dimension: "custody", fromState: { not: null } } })).toBe(moved);
  });
});
