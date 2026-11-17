// Phase 7 — reports read real records produced by the real workflow.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { recordScan } from "@/server/modules/scanning/engine";
import { closePickupBatch, closeReceipt, createPickupBatch, createReceipt } from "@/server/modules/batches/service";
import { assignToDriver, closeDispatchRun } from "@/server/modules/dispatch/service";
import { cancelOrder, recordOutcome } from "@/server/modules/delivery/service";
import { REPORTS } from "@/server/modules/reports/reports";
import { dashboardData } from "@/server/modules/dashboard/queries";
import { inventorySummary } from "@/server/modules/warehouse/inventory";
import { db } from "@/server/db";
import { asActor, makeMerchant, makeOrders, makeUser, makeZone, resetDb, type TestActor } from "../helpers";

let ops: TestActor, pickup: TestActor, wh: TestActor, driver: TestActor;
let merchant: { id: string }, zone: { id: string };
const run = (key: string, f = {}) => REPORTS.find((r) => r.key === key)!.run(f, 1000);
const scan = (a: TestActor, batchId: string, code: string) => recordScan(a, { batchId, code, clientScanId: randomUUID() });

beforeEach(async () => {
  await resetDb();
  ops = asActor(await makeUser("OPS_MANAGER"));
  pickup = asActor(await makeUser("PICKUP"));
  wh = asActor(await makeUser("WAREHOUSE"));
  driver = asActor(await makeUser("DRIVER"));
  merchant = await makeMerchant("REP");
  zone = await makeZone();
});

describe("Reports", () => {
  it("reflect the workflow: deliveries, failures, cancellations, inventory, missing and cash", async () => {
    const orders = await makeOrders(6, { merchantId: merchant.id, zoneId: zone.id, createdById: ops.id, cod: "40" });
    const pk = await createPickupBatch(ops, { merchantId: merchant.id, assigneeId: pickup.id });
    for (const o of orders) await scan(pickup, pk.id, o.barcode);
    await closePickupBatch(pickup, pk.id, {});
    const wr = await createReceipt(wh, { pickupBatchIds: [pk.id] });
    for (const o of orders.slice(0, 5)) await scan(wh, wr.id, o.barcode);
    await closeReceipt(wh, wr.id, { note: "one not in the bag" }); // orders[5] → missing

    const run1 = await assignToDriver(ops, { driverId: driver.id, orderIds: orders.slice(0, 4).map((o) => o.id) });
    for (const o of orders.slice(0, 4)) await scan(wh, run1.batchId, o.barcode);
    await closeDispatchRun(wh, run1.batchId);
    const act = (id: string, outcome: "DELIVERED" | "FAILED", extra = {}) => recordOutcome(driver, { orderId: id, outcome, clientActionId: randomUUID(), ...extra });
    await act(orders[0]!.id, "DELIVERED", { codCollected: "40" });
    await act(orders[1]!.id, "DELIVERED", { codCollected: "35", reason: "Customer paid less" });
    await act(orders[2]!.id, "FAILED", { reason: "Customer not answering" });
    await cancelOrder(ops, { orderId: orders[3]!.id, reason: "Customer refused" });

    const all = await run("orders");
    expect(all.rows).toHaveLength(6);

    const delivery = await run("delivery");
    const total = delivery.rows.at(-1)!;
    expect(total).toMatchObject({ day: "Total", created: 6, delivered: 2, failed: 1, cancelled: 1, success: "66.7%" });

    const drivers = await run("drivers");
    expect(drivers.rows.find((r) => r.driver === driver.name)).toMatchObject({ loaded: 4, delivered: 2, failed: 1, cancelled: 1, usd: "75.00", diffs: 1 });

    const inventory = await run("inventory");
    expect(inventory.rows).toHaveLength(1); // orders[4] still in the warehouse
    expect((await run("missing")).rows).toHaveLength(1);
    expect((await run("returns")).rows).toHaveLength(1);
    expect((await run("settlements")).rows).toHaveLength(0);
    const statement = await run("statement", { merchantId: merchant.id, currency: "USD" });
    expect(statement.rows.map((r) => r.type)).toEqual(["Opening balance", "Closing balance"]); // nothing posted
  });

  it("dashboard figures equal direct database counts, and each package is counted in one place", async () => {
    const orders = await makeOrders(8, { merchantId: merchant.id, zoneId: zone.id, createdById: ops.id, cod: "40" });
    const pk = await createPickupBatch(ops, { merchantId: merchant.id, assigneeId: pickup.id });
    for (const o of orders.slice(0, 7)) await scan(pickup, pk.id, o.barcode); // orders[7] stays at the merchant
    await closePickupBatch(pickup, pk.id, { note: "one not ready" });
    const wr = await createReceipt(wh, { pickupBatchIds: [pk.id] });
    for (const o of orders.slice(0, 6)) await scan(wh, wr.id, o.barcode);
    await closeReceipt(wh, wr.id, { note: "one missing" }); // orders[6] missing (was in transit)
    const run1 = await assignToDriver(ops, { driverId: driver.id, orderIds: orders.slice(0, 4).map((o) => o.id) });
    for (const o of orders.slice(0, 3)) await scan(wh, run1.batchId, o.barcode); // orders[3] assigned, not loaded
    const act = (id: string, outcome: "DELIVERED" | "FAILED", extra = {}) => recordOutcome(driver, { orderId: id, outcome, clientActionId: randomUUID(), ...extra });
    await act(orders[0]!.id, "DELIVERED", { codCollected: "40" });
    await act(orders[1]!.id, "FAILED", { reason: "Customer not answering" });

    const d = await dashboardData("today");
    const raw = async (sql: string) => Number((await db.$queryRawUnsafe<{ n: bigint }[]>(sql))[0]!.n);
    expect(d.kpis.total).toBe(await raw(`SELECT count(*) n FROM orders`));
    expect(d.kpis.pendingPickup).toBe(await raw(`SELECT count(*) n FROM orders WHERE status = 'REGISTERED'`));
    expect(d.kpis.inTransit).toBe(await raw(`SELECT count(*) n FROM orders WHERE custody = 'WITH_PICKUP_AGENT'`));
    expect(d.kpis.inWarehouse).toBe(await raw(`SELECT count(*) n FROM orders WHERE custody = 'AT_WAREHOUSE' AND status <> 'CANCELLED'`));
    expect(d.kpis.outForDelivery).toBe(await raw(`SELECT count(*) n FROM orders WHERE custody = 'WITH_DRIVER' AND status IN ('OUT_FOR_DELIVERY','ATTEMPTED','POSTPONED')`));
    expect(d.kpis.missing).toBe(await raw(`SELECT count(*) n FROM orders WHERE custody = 'MISSING'`));
    expect(d.kpis.deliveredToday).toBe(1);
    expect(d.kpis.assignedNotLoaded).toBe(1);
    expect(d.kpis.failedToday).toBe(1);
    expect(d.codHeld).toEqual([{ currency: "USD", amount: "40.00", count: 1 }]);
    // Expected split of the 8 packages: 1 at merchant, 0 in transit, 1 missing, 3 in warehouse (incl. 1 assigned), 2 with the driver, 1 delivered.
    expect(d.kpis).toMatchObject({ pendingPickup: 1, inTransit: 0, missing: 1, inWarehouse: 3, outForDelivery: 2 });
    expect(d.kpis.pendingPickup + d.kpis.inTransit + d.kpis.missing + d.kpis.inWarehouse + d.kpis.outForDelivery + 1).toBe(d.kpis.total);
    const inv = await inventorySummary();
    expect(inv).toMatchObject({ inWarehouse: 3, missing: 1, inbound: 0 });
  });
});
