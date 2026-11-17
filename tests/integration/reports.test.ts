// Phase 7 — reports read real records produced by the real workflow.
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { recordScan } from "@/server/modules/scanning/engine";
import { closePickupBatch, closeReceipt, createPickupBatch, createReceipt } from "@/server/modules/batches/service";
import { assignToDriver, closeDispatchRun } from "@/server/modules/dispatch/service";
import { cancelOrder, recordOutcome } from "@/server/modules/delivery/service";
import { REPORTS } from "@/server/modules/reports/reports";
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
});
