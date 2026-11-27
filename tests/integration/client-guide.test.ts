// The client process guide (Delivery_System_Process_Guide_Redesigned.pdf), executed end to end
// on the isolated test database with the real services every screen calls, one role at a time.
//
//   Main shipment (exactly as in the guide): Cedar Glow Cosmetics → Rana Haddad, Hamra,
//   COD USD 45.00, fee USD 5.00, merchant net USD 40.00.
//   Exceptions (guide steps 5–6), on a second merchant so the guide's figures stay exact:
//   a failed delivery, a refusal that goes back to the merchant, and a wrong COD amount.
//
// Financial posting stays OFF, as in production: drafts and settlement preparation work,
// approving / paying / confirming are refused by the server.
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/auth/guard";
import { createOrder } from "@/server/modules/orders/service";
import { commitImport, previewImport } from "@/server/modules/orders/import";
import { listOrders } from "@/server/modules/orders/queries";
import { recordScan } from "@/server/modules/scanning/engine";
import { closePickupBatch, closeReceipt, createPickupBatch, createReceipt } from "@/server/modules/batches/service";
import { assignToDriver, closeDispatchRun } from "@/server/modules/dispatch/service";
import { cancelOrder, recordOutcome } from "@/server/modules/delivery/service";
import { driverCashOrders, driverToday } from "@/server/modules/drivers/app-queries";
import { closeMerchantReturn, closeReturnReceipt, createMerchantReturn, createReturnReceipt } from "@/server/modules/returns/service";
import { approveAdvance, createAdvanceDraft } from "@/server/modules/finance/advances";
import { confirmSettlement, openSettlement } from "@/server/modules/finance/settlements";
import { PostingDisabledError } from "@/server/modules/finance/common";
import { portalOrder } from "@/server/modules/portal/queries";
import { dashboardData } from "@/server/modules/dashboard/queries";
import { merchantFinancials } from "@/server/modules/merchants/service";
import { custodyIntegrity } from "@/server/modules/custody/queries";
import { toCsv } from "@/lib/csv";
import { asActor, makeUser, resetDb, type TestActor } from "../helpers";

let ops: TestActor, entry: TestActor, pickup: TestActor, wh: TestActor, acct: TestActor, ahmad: TestActor, cgcUser: TestActor, atlasUser: TestActor;
let cgc: { id: string }, atlas: { id: string }, hamra: { id: string };
const scan = (a: TestActor, batchId: string, code: string) => recordScan(a, { batchId, code, clientScanId: randomUUID() });
const order = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const named = async (role: Parameters<typeof makeUser>[0], name: string, merchantId?: string) => {
  const u = await makeUser(role, merchantId);
  return asActor(await db.user.update({ where: { id: u.id }, data: { name } }));
};

beforeAll(async () => {
  delete process.env.FINANCE_POSTING_ENABLED; // posting off, as in production
  await resetDb();
  hamra = await db.zone.create({ data: { name: "Hamra", nameAr: "الحمرا", region: "Beirut" } });
  cgc = await db.merchant.create({ data: { code: "CGC", name: "Cedar Glow Cosmetics", phone: "+9613123456", zoneId: hamra.id } });
  atlas = await db.merchant.create({ data: { code: "ATL", name: "Atlas Sneakers", phone: "+9613654321", zoneId: hamra.id } });
  const admin = await named("SUPER_ADMIN", "Nadine Saliba");
  await db.feeRule.create({ data: { scope: "GLOBAL", currency: "USD", amount: "5.00", createdById: admin.id } });
  ops = await named("OPS_MANAGER", "Marc Rahme");
  entry = await named("DATA_ENTRY", "Lara Nassar");
  pickup = await named("PICKUP", "Hassan Barakat");
  wh = await named("WAREHOUSE", "Karim Haddad");
  acct = await named("ACCOUNTANT", "Joelle Khoury");
  ahmad = await named("DRIVER", "Ahmad Darwish");
  await db.driverProfile.create({ data: { userId: ahmad.id, homeZoneId: hamra.id } }).catch(() => undefined);
  cgcUser = await named("MERCHANT", "Rasha Fakhoury", cgc.id);
  atlasUser = await named("MERCHANT", "Atlas owner", atlas.id);
});

describe("Client process guide, steps 1–9", () => {
  let rana: string, failed: string, refused: string, shortPaid: string, imported: string;

  it("01 Data entry: registers the order with a tracking number and the USD 5.00 fee", async () => {
    const r = await createOrder(entry, { merchantId: cgc.id, barcode: "CGC-100001", externalRef: "#4521", customerName: "Rana Haddad", phone: "03 123 456", address: "Bldg 12, Hamra St., 3rd floor", zoneId: hamra.id, codAmount: "45.00", currency: "USD" });
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    rana = r.data.id;
    expect(r.data.trackingCode).toMatch(/^DL-\d{6}$/);
    expect(await order(rana)).toMatchObject({ status: "REGISTERED", custody: "AT_MERCHANT", currency: "USD", merchantFinStatus: "NOT_ELIGIBLE" });
    expect((await order(rana)).codAmount.toFixed(2)).toBe("45.00");
    expect((await order(rana)).deliveryFee.toFixed(2)).toBe("5.00");
    expect(await db.custodyEvent.count({ where: { orderId: rana } })).toBe(1);
    // Same barcode for the same merchant is refused; roles without orders.create are refused.
    const dup = await createOrder(entry, { merchantId: cgc.id, barcode: "CGC-100001", customerName: "X", phone: "03 123 456", address: "Somewhere", zoneId: hamra.id, codAmount: "1", currency: "USD" });
    expect(dup.ok).toBe(false);
    await expect(createOrder(pickup, { merchantId: cgc.id, barcode: "Z-1", customerName: "X", phone: "03 123 456", address: "A", zoneId: hamra.id, codAmount: "1", currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);

    // The exception orders (second merchant), and one more through Orders → Import (CSV template).
    const mk = async (barcode: string, name: string, cod: string) => {
      const x = await createOrder(entry, { merchantId: atlas.id, barcode, customerName: name, phone: "70 123 456", address: "Hamra main road", zoneId: hamra.id, codAmount: cod, currency: "USD" });
      if (!x.ok) throw new Error(JSON.stringify(x.errors));
      return x.data.id;
    };
    failed = await mk("ATL-1", "Maya Khoury", "60.00");
    refused = await mk("ATL-2", "Ali Saad", "30.00");
    shortPaid = await mk("ATL-3", "Rim Abboud", "50.00");
    const csv = Buffer.from(toCsv([
      ["Merchant", "Barcode", "Reference", "Recipient", "Phone", "Phone2", "Address", "Area", "City", "COD", "Currency", "Notes"],
      ["ATL", "ATL-IMP-1", "", "Tala Khoury", "03 999 888", "", "Bldg 3, Bliss St.", "Hamra", "Beirut", "20.00", "USD", ""],
    ]));
    const preview = await previewImport(entry, { fileName: "orders.csv", bytes: csv });
    expect(preview.rows.filter((r) => r.errors.length === 0)).toHaveLength(1);
    const committed = await commitImport(entry, { fileName: "orders.csv", bytes: csv, idempotencyKey: randomUUID() });
    expect(committed.created).toBe(1);
    imported = (await db.order.findFirstOrThrow({ where: { barcode: "ATL-IMP-1" } })).id;
    expect(await order(imported)).toMatchObject({ status: "REGISTERED", custody: "AT_MERCHANT" });
  });

  it("02 Pickup: scans the packages at the merchant, then Review & close", async () => {
    const pk = await createPickupBatch(pickup, { merchantId: cgc.id, assigneeId: pickup.id });
    expect((await scan(pickup, pk.id, "CGC-100001")).result).toBe("OK");
    expect((await scan(pickup, pk.id, "CGC-100001")).result).toBe("DUPLICATE"); // double scan changes nothing
    expect((await scan(pickup, pk.id, "NOT-REGISTERED")).result).toBe("UNKNOWN");
    expect(await closePickupBatch(pickup, pk.id, {})).toMatchObject({ collected: 1, notCollected: 0 });
    expect(await order(rana)).toMatchObject({ status: "PICKED_UP", custody: "WITH_PICKUP_AGENT", custodyHolderId: pickup.id });

    const pk2 = await createPickupBatch(pickup, { merchantId: atlas.id, assigneeId: pickup.id });
    for (const b of ["ATL-1", "ATL-2", "ATL-3", "ATL-IMP-1"]) expect((await scan(pickup, pk2.id, b)).result).toBe("OK");
    await closePickupBatch(pickup, pk2.id, {});
    // A driver cannot open pickup batches.
    await expect(createPickupBatch(ahmad, { merchantId: cgc.id, assigneeId: ahmad.id })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("03 Warehouse: receives and verifies; the order becomes eligible for the next advance", async () => {
    const batches = await db.batch.findMany({ where: { type: "PICKUP" }, select: { id: true } });
    const wr = await createReceipt(wh, { pickupBatchIds: batches.map((b) => b.id) });
    for (const b of ["CGC-100001", "ATL-1", "ATL-2", "ATL-3"]) expect((await scan(wh, wr.id, b)).result).toBe("OK");
    // ATL-IMP-1 is not scanned: it goes to the missing list under the pickup employee.
    expect(await closeReceipt(wh, wr.id, { note: "One parcel not in the van" })).toMatchObject({ received: 4, missing: 1 });
    expect(await order(rana)).toMatchObject({ status: "IN_WAREHOUSE", custody: "AT_WAREHOUSE", merchantFinStatus: "ELIGIBLE" });
    expect(await order(imported)).toMatchObject({ custody: "MISSING", custodyHolderId: pickup.id });
  });

  it("04 Dispatch: assigning moves nothing; the loading scan hands the package to Ahmad", async () => {
    const run = await assignToDriver(ops, { driverId: ahmad.id, orderIds: [rana, failed, refused, shortPaid] });
    expect(await order(rana)).toMatchObject({ custody: "AT_WAREHOUSE", assignedBatchId: run.batchId, driverId: null }); // assigned to the run, not moved
    for (const b of ["CGC-100001", "ATL-1", "ATL-2", "ATL-3"]) expect((await scan(wh, run.batchId, b)).result).toBe("OK");
    await closeDispatchRun(wh, run.batchId);
    expect(await order(rana)).toMatchObject({ status: "OUT_FOR_DELIVERY", custody: "WITH_DRIVER", custodyHolderId: ahmad.id });
    // The manifest reads the run's batch: the package is on it.
    expect(await db.batchItem.count({ where: { batchId: run.batchId, orderId: rana } })).toBe(1);
  });

  it("05 Driver: sees his packages, delivers USD 45.00; exceptions are recorded", async () => {
    const today = await driverToday(ahmad);
    expect(today.active.map((o) => o.id).sort()).toEqual([rana, failed, refused, shortPaid].sort());
    await recordOutcome(ahmad, { orderId: rana, outcome: "DELIVERED", codCollected: "45.00", clientActionId: randomUUID() });
    expect(await order(rana)).toMatchObject({ status: "DELIVERED", codStatus: "HELD_BY_DRIVER", codDiscrepancy: false });
    expect((await order(rana)).codCollected?.toFixed(2)).toBe("45.00");

    await recordOutcome(ahmad, { orderId: failed, outcome: "FAILED", reason: "Customer not answering", clientActionId: randomUUID() });
    await recordOutcome(ahmad, { orderId: refused, outcome: "CANCEL_REQUESTED", reason: "Customer refused the package", clientActionId: randomUUID() });
    await recordOutcome(ahmad, { orderId: shortPaid, outcome: "DELIVERED", codCollected: "40.00", reason: "Customer paid less", clientActionId: randomUUID() });
    expect(await order(failed)).toMatchObject({ status: "ATTEMPTED", custody: "WITH_DRIVER" });
    expect(await order(shortPaid)).toMatchObject({ status: "DELIVERED", codDiscrepancy: true });
    await cancelOrder(ops, { orderId: refused, reason: "Customer refused" }); // operations confirm
    expect(await order(refused)).toMatchObject({ status: "CANCELLED", custody: "WITH_DRIVER" });

    // His Cash screen: USD 45.00 + USD 40.00 actually collected.
    const cash = await driverCashOrders(ahmad);
    expect(cash.map((c) => c.codCollected?.toFixed(2)).sort()).toEqual(["40.00", "45.00"]);
    expect((await driverToday(ahmad)).codHeld).toEqual([{ currency: "USD", amount: "85.00", count: 2 }]);
    // A driver can act only on packages he holds.
    const other = await named("DRIVER", "Johnny Maalouf");
    await expect(recordOutcome(other, { orderId: failed, outcome: "DELIVERED", codCollected: "60", clientActionId: randomUUID() })).rejects.toThrow();
  });

  it("06 Evening check-in: failed and refused packages come back; the refusal returns to the merchant", async () => {
    const rr = await createReturnReceipt(wh, { driverId: ahmad.id });
    expect(rr.expected).toBe(2);
    for (const b of ["ATL-1", "ATL-2"]) expect((await scan(wh, rr.id, b)).result).toBe("OK");
    expect(await closeReturnReceipt(wh, rr.id, {})).toMatchObject({ received: 2, missing: 0 });
    expect(await order(failed)).toMatchObject({ custody: "AT_WAREHOUSE" }); // ready to re-dispatch
    expect(await order(refused)).toMatchObject({ custody: "AT_WAREHOUSE", status: "CANCELLED" });

    const handover = await createMerchantReturn(ops, { merchantId: atlas.id, assigneeId: pickup.id });
    expect(handover.expected).toBe(1);
    expect((await scan(pickup, handover.id, "ATL-2")).result).toBe("OK");
    await closeMerchantReturn(pickup, handover.id);
    expect(await order(refused)).toMatchObject({ custody: "RETURNED_TO_MERCHANT", returnStage: "RETURNED_TO_MERCHANT" });
  });

  it("07 Accounting: settlement shows Ahmad's cash; Cedar Glow's draft is 45 − 5 = 40; posting stays locked", async () => {
    const s = await openSettlement(acct, { driverId: ahmad.id, currency: "USD" });
    expect(s).toMatchObject({ deliveries: 2, expected: "85.00" });
    await expect(confirmSettlement(acct, s.id, { received: "85" })).rejects.toBeInstanceOf(PostingDisabledError);

    const draft = await createAdvanceDraft(acct, { merchantId: cgc.id, currency: "USD" });
    expect(draft).toMatchObject({ orders: 1, gross: "45.00", fees: "5.00", net: "40.00" });
    await expect(approveAdvance(acct, draft.id)).rejects.toBeInstanceOf(PostingDisabledError);
    await expect(createAdvanceDraft(entry, { merchantId: cgc.id, currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(merchantFinancials(entry, cgc.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.journalEntry.count()).toBe(0); // nothing posted
  });

  it("08 Merchant portal: Cedar Glow follows its own order only, without staff details", async () => {
    const mine = await portalOrder(cgcUser, rana);
    expect(mine).not.toBeNull();
    expect(mine).not.toHaveProperty("custodyHolder");
    expect(mine).not.toHaveProperty("driver");
    expect(await portalOrder(atlasUser, rana)).toBeNull();
    expect(await portalOrder(cgcUser, failed)).toBeNull();
    expect((await listOrders(cgcUser, { page: 1, pageSize: 50 })).rows.map((r) => r.id)).toEqual([rana]);
  });

  it("09 Dashboard: positions, today's deliveries, cash by currency and the decision list", async () => {
    const d = await dashboardData("today");
    expect(d.kpis).toMatchObject({ deliveredToday: 2, cancelledToday: 1, inWarehouse: 1, missing: 1 });
    expect(d.codHeld).toEqual([{ currency: "USD", amount: "85.00", count: 2 }]);
    expect(d.attention).toMatchObject({ missing: 1, discrepancies: 1 });
    expect(await custodyIntegrity()).toMatchObject({ ok: true, total: 5 });
  });
});
