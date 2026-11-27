// Driver assignments, end to end on isolated test data: assignment → loading (simulated
// scans through the real scan action) → close run → delivery outcomes → returns, checking
// at every step what the admin driver view and the driver app show, and that the
// database filters agree with the single stage classifier (domain/state/driver-stage).
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/server/auth/guard";
import { db } from "@/server/db";
import { SIMULATED_SCAN_DEVICE } from "@/domain/scan-simulation";
import { DRIVER_STAGES, driverStage } from "@/domain/state/driver-stage";
import { closePickupBatch, closeReceipt, createPickupBatch, createReceipt } from "@/server/modules/batches/service";
import { assignToDriver, closeDispatchRun } from "@/server/modules/dispatch/service";
import { cancelOrder, recordOutcome } from "@/server/modules/delivery/service";
import { closeReturnReceipt, createReturnReceipt } from "@/server/modules/returns/service";
import { driverStageCounts, filterWhere, stageWhere, withStages, workloadByDriver } from "@/server/modules/drivers/assignments";
import { driverOrders } from "@/server/modules/drivers/app-queries";
import { asActor, makeMerchant, makeOrders, makeUser, makeZone, resetDb } from "../helpers";

let signedIn: Actor | null = null;
vi.mock("@/server/auth/guard", async (orig) => ({ ...(await orig<typeof import("@/server/auth/guard")>()), getActor: async () => signedIn }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const { scanAction } = await import("@/app/(app)/batches/actions");

async function skipScan(as: Actor, batchId: string, code: string) {
  signedIn = as;
  const r = await scanAction({ batchId, code, clientScanId: randomUUID().replaceAll("-", ""), device: SIMULATED_SCAN_DEVICE });
  if (!r.ok) throw new Error(r.error);
  return r.data.result;
}

let admin: Actor, ops: Actor, wh: Actor, pickup: Actor, driver: Actor, other: Actor;
let orders: { id: string; trackingCode: string }[];
let runId: string;
const act = () => randomUUID();
const ids = (i: number[]) => i.map((n) => orders[n]!.id);

/** Admin view counts for the driver (the same functions the /drivers pages call). */
async function adminView(d = driver) {
  const counts = await driverStageCounts(admin, d.id);
  const work = (await workloadByDriver(admin, [d.id])).get(d.id)!;
  return { counts, work };
}

/** Every stage filter returns exactly the orders the classifier puts in that stage. */
async function expectFiltersAgree(d: Actor) {
  for (const s of DRIVER_STAGES) {
    const rows = await db.order.findMany({ where: stageWhere(s, d.id), select: { id: true } });
    for (const r of await withStages(rows, d.id)) expect(r.stage, `filter ${s}`).toBe(s);
  }
  const all = await withStages(await db.order.findMany({ select: { id: true } }), d.id);
  for (const s of DRIVER_STAGES) expect(await db.order.count({ where: stageWhere(s, d.id) }), `count ${s}`).toBe(all.filter((r) => r.stage === s).length);
}

beforeAll(async () => {
  await resetDb();
  admin = asActor(await makeUser("SUPER_ADMIN"));
  ops = asActor(await makeUser("OPS_MANAGER"));
  wh = asActor(await makeUser("WAREHOUSE"));
  pickup = asActor(await makeUser("PICKUP"));
  driver = asActor(await makeUser("DRIVER"));
  other = asActor(await makeUser("DRIVER"));
  const m = await makeMerchant("DAS");
  const z = await makeZone("Hamra");
  orders = await makeOrders(6, { merchantId: m.id, zoneId: z.id, createdById: admin.id, cod: "20.00" });
  const pk = await createPickupBatch(ops, { merchantId: m.id, assigneeId: pickup.id });
  for (const o of orders) await skipScan(pickup, pk.id, o.trackingCode);
  await closePickupBatch(pickup, pk.id, {});
  const wr = await createReceipt(wh, { pickupBatchIds: [pk.id] });
  for (const o of orders) await skipScan(wh, wr.id, o.trackingCode);
  await closeReceipt(wh, wr.id, {});
});

describe("Driver assignments: admin view and driver app stay in step", () => {
  it("assignment shows at once as Assigned in the admin view; the driver sees only a waiting count", async () => {
    runId = (await assignToDriver(ops, { driverId: driver.id, orderIds: ids([0, 1, 2, 3, 4, 5]) })).batchId;
    const { counts, work } = await adminView();
    expect(counts).toMatchObject({ ASSIGNED: 6, RECEIVED: 0, OUT_FOR_DELIVERY: 0, CURRENT: 6, ALL: 6 });
    expect(work).toEqual({ ASSIGNED: 6, RECEIVED: 0, OUT_FOR_DELIVERY: 0, RETURNING: 0 });
    const app = await driverOrders(driver, "todo");
    expect(app.counts).toEqual({ todo: 0, done: 0, failed: 0, all: 0 }); // not the driver's until loaded
    expect(app.waitingAtWarehouse).toBe(6);
    expect((await driverOrders(other, "todo")).waitingAtWarehouse).toBe(0);
    await expectFiltersAgree(driver);
  });

  it("a loading scan (Skip scan) turns Assigned into Received by driver; closing the run makes it Out for delivery", async () => {
    for (const o of orders.slice(0, 5)) expect(await skipScan(wh, runId, o.trackingCode)).toBe("OK");
    expect((await adminView()).counts).toMatchObject({ ASSIGNED: 1, RECEIVED: 5, OUT_FOR_DELIVERY: 0 });
    expect((await driverOrders(driver, "todo")).counts.todo).toBe(5);
    await expectFiltersAgree(driver);

    await closeDispatchRun(wh, runId, "One not loaded"); // order 5 stays in the warehouse
    const { counts, work } = await adminView();
    expect(counts).toMatchObject({ ASSIGNED: 0, RECEIVED: 0, OUT_FOR_DELIVERY: 5, CURRENT: 5 });
    expect(work.OUT_FOR_DELIVERY).toBe(5);
    expect((await driverOrders(driver, "todo")).waitingAtWarehouse).toBe(0);
    await expectFiltersAgree(driver);
  });

  it("delivered, failed, postponed and cancelled outcomes move the counts in both views", async () => {
    await recordOutcome(driver, { orderId: orders[0]!.id, outcome: "DELIVERED", codCollected: "20.00", clientActionId: act() });
    await recordOutcome(driver, { orderId: orders[1]!.id, outcome: "FAILED", reason: "Customer not answering", clientActionId: act() });
    await recordOutcome(driver, { orderId: orders[2]!.id, outcome: "POSTPONED", postponedUntil: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), reason: "Customer asked", clientActionId: act() });
    await recordOutcome(driver, { orderId: orders[3]!.id, outcome: "CANCEL_REQUESTED", reason: "Customer refused", clientActionId: act() });
    await cancelOrder(ops, { orderId: orders[3]!.id, reason: "Customer refused" });

    const { counts } = await adminView();
    // Failed and postponed stay with the driver, still to deliver; the refusal is held as a return.
    expect(counts).toMatchObject({ OUT_FOR_DELIVERY: 3, RETURNING: 1, DELIVERED: 1, CANCELLED_FAILED: 0, CURRENT: 4, ALL: 5 });
    const app = await driverOrders(driver, "todo");
    expect(app.counts).toEqual({ todo: 3, done: 1, failed: 1, all: 5 });
    expect((await driverOrders(driver, "done")).rows.map((r) => r.id)).toEqual([orders[0]!.id]);
    expect((await driverOrders(driver, "failed")).rows.map((r) => [r.id, r.stage])).toEqual([[orders[3]!.id, "RETURNING"]]);
    await expectFiltersAgree(driver);
  });

  it("after the evening check-in, the failed and refused packages count as Cancelled / failed", async () => {
    const rr = await createReturnReceipt(wh, { driverId: driver.id });
    for (const n of [1, 3]) expect(await skipScan(wh, rr.id, orders[n]!.trackingCode)).toBe("OK");
    await closeReturnReceipt(ops, rr.id, { note: "Undelivered ones stay with the driver", keepWithDriver: true });
    const { counts, work } = await adminView();
    expect(counts).toMatchObject({ OUT_FOR_DELIVERY: 2, RETURNING: 0, DELIVERED: 1, CANCELLED_FAILED: 2, CURRENT: 2 });
    expect(work).toEqual({ ASSIGNED: 0, RECEIVED: 0, OUT_FOR_DELIVERY: 2, RETURNING: 0 });
    const app = await driverOrders(driver, "failed");
    expect(app.counts).toEqual({ todo: 2, done: 1, failed: 2, all: 5 });
    expect(app.rows.map((r) => r.stage).sort()).toEqual(["CANCELLED_FAILED", "CANCELLED_FAILED"]);
    await expectFiltersAgree(driver);
  });

  it("re-assigning the failed package to another driver moves it to that driver's Assigned", async () => {
    await assignToDriver(ops, { driverId: other.id, orderIds: ids([1]) });
    expect((await adminView(other)).counts).toMatchObject({ ASSIGNED: 1, CURRENT: 1 });
    // History is kept for the first driver until the new one loads it.
    expect((await adminView()).counts.CANCELLED_FAILED).toBe(2);
    await expectFiltersAgree(other);
    await expectFiltersAgree(driver);
  });

  it("respects permissions: drivers only see their own orders; filters never widen the scope", async () => {
    const mine = await driverOrders(driver, "all");
    expect(mine.rows.every((r) => orders.slice(0, 5).some((o) => o.id === r.id))).toBe(true);
    expect((await driverOrders(other, "all")).counts.all).toBe(0); // assigned to other, not loaded: not theirs yet
    const merchantUser = asActor(await makeUser("MERCHANT", (await makeMerchant("OTH")).id));
    expect(await driverStageCounts(merchantUser, driver.id)).toMatchObject({ ALL: 0, CURRENT: 0 }); // other merchant's orders
    const acctView = await driverStageCounts(asActor(await makeUser("ACCOUNTANT")), driver.id);
    expect(acctView.ALL).toBe(5);
    await expect(driverStageCounts(asActor(await makeUser("PICKUP")), driver.id)).resolves.toMatchObject({ ALL: 0 }); // pickup scope: own pickups only
  });

  it("the classifier ignores orders that are not this driver's", () => {
    const base = { status: "OUT_FOR_DELIVERY" as const, custody: "WITH_DRIVER" as const, custodyHolderId: "x", driverId: "x", assignedBatchId: null };
    expect(driverStage(base, "y")).toBeNull();
    expect(driverStage(base, "x")).toBe("OUT_FOR_DELIVERY");
    expect(driverStage({ ...base, assignedBatchId: "run" }, "x")).toBe("RECEIVED");
    expect(filterWhere("ALL", "x")).toHaveProperty("OR");
  });
});
