// The complete business process on isolated test data, one role at a time, with the
// real services every screen calls and simulated ("Skip scan") scans through the real
// scan action:
//
//   Super Admin sets up a merchant, fees and staff → Data Entry registers 5 orders
//   (USD and LBP) → Pickup → Warehouse → Dispatch → Driver (expected COD, deliveries,
//   a short payment, a failure, a refusal) → evening check-in and return to the
//   merchant → driver settlement → merchant accounting → dashboard and reports.
//
// Financial posting stays OFF (as configured): settlement and advance drafts are
// prepared and checked, confirming/approving is refused. The last block shows, in this
// test process only, what confirming would do once posting is approved — it does not
// enable posting anywhere else.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/server/auth/guard";
import { ForbiddenError } from "@/server/auth/guard";
import { db } from "@/server/db";
import { SIMULATED_SCAN_DEVICE } from "@/domain/scan-simulation";
import { saveMerchant } from "@/server/modules/merchants/service";
import { addFeeRule } from "@/server/modules/settings/service";
import { createUser } from "@/server/modules/users/service";
import { createOrder } from "@/server/modules/orders/service";
import { closePickupBatch, closeReceipt, createPickupBatch, createReceipt } from "@/server/modules/batches/service";
import { assignToDriver, closeDispatchRun } from "@/server/modules/dispatch/service";
import { cancelOrder, recordOutcome } from "@/server/modules/delivery/service";
import { driverToday } from "@/server/modules/drivers/app-queries";
import { listDrivers } from "@/server/modules/drivers/queries";
import { closeMerchantReturn, closeReturnReceipt, createMerchantReturn, createReturnReceipt } from "@/server/modules/returns/service";
import { confirmSettlement, openSettlement, settlementCandidates } from "@/server/modules/finance/settlements";
import { approveAdvance, createAdvanceDraft } from "@/server/modules/finance/advances";
import { PostingDisabledError } from "@/server/modules/finance/common";
import { driverBalances } from "@/server/modules/finance/statements";
import { merchantFinancials } from "@/server/modules/merchants/service";
import { dashboardData } from "@/server/modules/dashboard/queries";
import { REPORTS } from "@/server/modules/reports/reports";
import { custodyIntegrity } from "@/server/modules/custody/queries";
import { asActor, makeUser, resetDb } from "../helpers";

// The scan action reads the signed-in user from the session cookie; stand in for it.
let signedIn: Actor | null = null;
vi.mock("@/server/auth/guard", async (orig) => ({ ...(await orig<typeof import("@/server/auth/guard")>()), getActor: async () => signedIn }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const { scanAction } = await import("@/app/(app)/batches/actions");

/** "Skip scan" as the given employee, through the real scan action. */
async function skipScan(as: Actor, batchId: string, trackingCode: string) {
  signedIn = as;
  const r = await scanAction({ batchId, code: trackingCode, clientScanId: randomUUID().replaceAll("-", ""), device: SIMULATED_SCAN_DEVICE });
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
const order = (id: string) => db.order.findUniqueOrThrow({ where: { id } });
const act = () => randomUUID();

let admin: Actor, ops: Actor, entry: Actor, pickup: Actor, wh: Actor, acct: Actor, driver: Actor;
let merchantId: string, zoneId: string;
const o: Record<"full" | "short" | "lbp" | "failed" | "refused", { id: string; code: string }> = {} as never;

beforeAll(async () => {
  delete process.env.FINANCE_POSTING_ENABLED; // posting off, as configured
  await resetDb();
  admin = asActor(await makeUser("SUPER_ADMIN"));
  zoneId = (await db.zone.create({ data: { name: "Verdun", nameAr: "فردان", region: "Beirut" } })).id;
});
afterAll(() => {
  delete process.env.FINANCE_POSTING_ENABLED;
  signedIn = null;
});

describe("Complete delivery business process", () => {
  it("1 Super Admin: creates the merchant, the delivery fees and the staff accounts", async () => {
    const m = await saveMerchant(admin, { code: "SUQ", name: "Souk Verdun", phone: "01 234 567", zoneId, defaultCurrency: "USD" });
    if (!m.ok) throw new Error(JSON.stringify(m.errors));
    merchantId = m.data.id;
    expect(await addFeeRule(admin, { scope: "GLOBAL", currency: "USD", amount: "5.00" })).toMatchObject({ ok: true });
    expect(await addFeeRule(admin, { scope: "GLOBAL", currency: "LBP", amount: "450000" })).toMatchObject({ ok: true });

    const staff = async (role: Actor["role"], name: string) => {
      const r = await createUser(admin, { name, email: `${role.toLowerCase()}@scenario.test`, role, password: "scenario-password-1" });
      if (!r.ok) throw new Error(r.error);
      return asActor(await db.user.findUniqueOrThrow({ where: { email: `${role.toLowerCase()}@scenario.test` } }));
    };
    ops = await staff("OPS_MANAGER", "Ops Scenario");
    entry = await staff("DATA_ENTRY", "Entry Scenario");
    pickup = await staff("PICKUP", "Pickup Scenario");
    wh = await staff("WAREHOUSE", "Warehouse Scenario");
    acct = await staff("ACCOUNTANT", "Accountant Scenario");
    driver = await staff("DRIVER", "Driver Scenario");
    expect(await db.driverProfile.count({ where: { userId: driver.id } })).toBe(1);
    // Only merchants.manage may create merchants.
    await expect(saveMerchant(entry, { code: "NOPE", name: "Nope", phone: "01 234 567", defaultCurrency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("2 Data Entry: registers five orders, fees applied per currency", async () => {
    const mk = async (key: keyof typeof o, barcode: string, cod: string, currency: "USD" | "LBP") => {
      const r = await createOrder(entry, { merchantId, barcode, customerName: `Customer ${key}`, phone: "03 111 222", address: "Rue Verdun, Bldg 4", zoneId, codAmount: cod, currency });
      if (!r.ok) throw new Error(JSON.stringify(r.errors));
      o[key] = { id: r.data.id, code: r.data.trackingCode };
    };
    await mk("full", "SUQ-1", "50.00", "USD");
    await mk("short", "SUQ-2", "30.00", "USD");
    await mk("lbp", "SUQ-3", "900000", "LBP");
    await mk("failed", "SUQ-4", "40.00", "USD");
    await mk("refused", "SUQ-5", "20.00", "USD");
    expect((await order(o.full.id)).deliveryFee.toFixed(2)).toBe("5.00");
    expect((await order(o.lbp.id)).deliveryFee.toFixed(0)).toBe("450000");
    for (const k of Object.values(o)) expect(await order(k.id)).toMatchObject({ status: "REGISTERED", custody: "AT_MERCHANT" });
  });

  it("3 Pickup: collects all five with simulated scans", async () => {
    const pk = await createPickupBatch(ops, { merchantId, assigneeId: pickup.id });
    for (const k of Object.values(o)) expect((await skipScan(pickup, pk.id, k.code)).result).toBe("OK");
    expect((await skipScan(pickup, pk.id, o.full.code)).result).toBe("DUPLICATE"); // no double collection
    await closePickupBatch(pickup, pk.id, {});
    for (const k of Object.values(o)) expect(await order(k.id)).toMatchObject({ status: "PICKED_UP", custody: "WITH_PICKUP_AGENT", custodyHolderId: pickup.id });
    expect(await db.scanEvent.count({ where: { batchId: pk.id, device: SIMULATED_SCAN_DEVICE } })).toBe(6);
  });

  it("4 Warehouse: receives and verifies with simulated scans", async () => {
    const pk = await db.batch.findFirstOrThrow({ where: { type: "PICKUP" } });
    const wr = await createReceipt(wh, { pickupBatchIds: [pk.id] });
    for (const k of Object.values(o)) expect((await skipScan(wh, wr.id, k.code)).result).toBe("OK");
    expect(await closeReceipt(wh, wr.id, {})).toMatchObject({ received: 5, missing: 0 });
    for (const k of Object.values(o)) expect(await order(k.id)).toMatchObject({ status: "IN_WAREHOUSE", custody: "AT_WAREHOUSE", merchantFinStatus: "ELIGIBLE" });
  });

  it("5 Dispatch: assigns to the driver; loading (simulated scans) hands the packages over", async () => {
    const run = await assignToDriver(ops, { driverId: driver.id, orderIds: Object.values(o).map((k) => k.id) });
    // Assigned is not loaded: nothing expected from the driver yet.
    expect((await driverToday(driver)).codExpected).toEqual([]);
    for (const k of Object.values(o)) expect((await skipScan(wh, run.batchId, k.code)).result).toBe("OK");
    await closeDispatchRun(wh, run.batchId);
    for (const k of Object.values(o)) expect(await order(k.id)).toMatchObject({ status: "OUT_FOR_DELIVERY", custody: "WITH_DRIVER", custodyHolderId: driver.id });
  });

  it("6 Driver: sees the COD to collect, which is not cash held", async () => {
    const t = await driverToday(driver);
    expect(t.active).toHaveLength(5);
    expect(t.codExpected).toEqual(expect.arrayContaining([
      { currency: "USD", amount: "140.00", count: 4 },
      { currency: "LBP", amount: "900000.00", count: 1 },
    ]));
    expect(t.codHeld).toEqual([]);
  });

  it("7 Delivery: actual cash collected raises cash held; one short payment, one failure, one refusal", async () => {
    const id = act();
    await recordOutcome(driver, { orderId: o.full.id, outcome: "DELIVERED", codCollected: "50.00", clientActionId: id });
    await recordOutcome(driver, { orderId: o.full.id, outcome: "DELIVERED", codCollected: "50.00", clientActionId: id }); // retry of the same tap: replayed
    await expect(recordOutcome(driver, { orderId: o.full.id, outcome: "DELIVERED", codCollected: "50.00", clientActionId: act() })).rejects.toThrow(); // second collection refused
    await recordOutcome(driver, { orderId: o.short.id, outcome: "DELIVERED", codCollected: "25.00", reason: "Customer paid less", clientActionId: act() });
    await recordOutcome(driver, { orderId: o.lbp.id, outcome: "DELIVERED", codCollected: "900000", clientActionId: act() });
    await recordOutcome(driver, { orderId: o.failed.id, outcome: "FAILED", reason: "Customer not answering", clientActionId: act() });
    await recordOutcome(driver, { orderId: o.refused.id, outcome: "CANCEL_REQUESTED", reason: "Customer refused the package", clientActionId: act() });
    await cancelOrder(ops, { orderId: o.refused.id, reason: "Customer refused" });

    expect(await order(o.short.id)).toMatchObject({ status: "DELIVERED", codStatus: "HELD_BY_DRIVER", codDiscrepancy: true });
    expect(await db.deliveryAttempt.count({ where: { orderId: o.full.id, outcome: "DELIVERED" } })).toBe(1);
    const t = await driverToday(driver);
    expect(t.codHeld).toEqual(expect.arrayContaining([
      { currency: "USD", amount: "75.00", count: 2 }, // 50 + 25 actually collected, not the 80 expected
      { currency: "LBP", amount: "900000.00", count: 1 },
    ]));
    expect(t.codExpected).toEqual([{ currency: "USD", amount: "40.00", count: 1 }]); // the failed one is still in hand
  });

  it("9 Returns: the failed and refused packages come back; the refusal goes back to the merchant", async () => {
    const rr = await createReturnReceipt(wh, { driverId: driver.id });
    expect(rr.expected).toBe(2);
    for (const k of [o.failed, o.refused]) expect((await skipScan(wh, rr.id, k.code)).result).toBe("OK");
    expect(await closeReturnReceipt(wh, rr.id, {})).toMatchObject({ received: 2, missing: 0 });
    expect(await order(o.failed.id)).toMatchObject({ status: "IN_WAREHOUSE", custody: "AT_WAREHOUSE" }); // ready for another run
    expect(await order(o.refused.id)).toMatchObject({ status: "CANCELLED", custody: "AT_WAREHOUSE" });
    expect((await driverToday(driver)).codExpected).toEqual([]);

    const handover = await createMerchantReturn(ops, { merchantId, assigneeId: pickup.id });
    expect(handover.expected).toBe(1);
    expect((await skipScan(pickup, handover.id, o.refused.code)).result).toBe("OK");
    await closeMerchantReturn(pickup, handover.id);
    expect(await order(o.refused.id)).toMatchObject({ custody: "RETURNED_TO_MERCHANT", returnStage: "RETURNED_TO_MERCHANT" });
  });

  it("8 Driver settlement: the accountant prepares one per currency; confirming is blocked while posting is off", async () => {
    const cand = (await settlementCandidates()).find((c) => c.id === driver.id)!;
    expect(cand.unsettled.map((u) => [u.currency, u.amount.toStorage(), u.count]).sort()).toEqual([["LBP", "900000.00", 1], ["USD", "75.00", 2]]);
    expect(cand.discrepancies).toBe(1);

    const usd = await openSettlement(acct, { driverId: driver.id, currency: "USD" });
    expect(usd).toMatchObject({ deliveries: 2, expected: "75.00" });
    await expect(openSettlement(acct, { driverId: driver.id, currency: "USD" })).rejects.toThrow(/already has an open USD settlement/); // no duplicate
    const lbp = await openSettlement(acct, { driverId: driver.id, currency: "LBP" });
    expect(lbp).toMatchObject({ deliveries: 1, expected: "900000.00" }); // never mixed with USD
    await expect(openSettlement(entry, { driverId: driver.id, currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(confirmSettlement(acct, usd.id, { received: "70.00", note: "Short 5" })).rejects.toBeInstanceOf(PostingDisabledError);
    // Preparing moves no money: the driver still holds the cash until a settlement is confirmed.
    expect((await driverToday(driver)).codHeld).toHaveLength(2);
    expect(await db.journalEntry.count()).toBe(0);
  });

  it("10 Merchant accounting: fees and the amount owed match the delivered orders", async () => {
    const fin = await merchantFinancials(acct, merchantId);
    const usd = fin.eligible.find((e) => e.currency === "USD")!;
    // Eligible = verified, not cancelled: full 50 + short 30 + failed 40 (still to deliver) = 120 COD, 3 × 5 fees.
    expect(usd).toMatchObject({ count: 3, cod: "120", fees: "15" });
    // Existing advance rule: merchants are advanced on warehouse-verified orders, before delivery
    // (the failed one is included) and at the registered COD (the short-paid one counts 30, not 25).
    const draft = await createAdvanceDraft(acct, { merchantId, currency: "USD" });
    expect(draft).toMatchObject({ gross: "120.00", fees: "15.00", net: "105.00", orders: 3 });
    const lbp = await createAdvanceDraft(acct, { merchantId, currency: "LBP" });
    expect(lbp).toMatchObject({ gross: "900000.00", fees: "450000.00", net: "450000.00", orders: 1 });
    await expect(approveAdvance(acct, draft.id)).rejects.toBeInstanceOf(PostingDisabledError);
    expect(fin.ledgerBalances).toEqual([]); // nothing posted, nothing owed on the ledger yet
  });

  it("11 Dashboard and reports agree with the transactions", async () => {
    const d = await dashboardData("today");
    expect(d.kpis).toMatchObject({ deliveredToday: 3, cancelledToday: 1, inWarehouse: 1, outForDelivery: 0, missing: 0, failedToday: 1 });
    expect(d.codHeld).toEqual(expect.arrayContaining([{ currency: "USD", amount: "75.00", count: 2 }, { currency: "LBP", amount: "900000.00", count: 1 }]));
    expect(d.attention.discrepancies).toBe(1);
    const staffView = (await listDrivers(acct)).find((x) => x.id === driver.id)!;
    expect(staffView.codHeld).toEqual(expect.arrayContaining([{ currency: "USD", amount: "75.00" }, { currency: "LBP", amount: "900000.00" }]));
    const report = await REPORTS.find((r) => r.key === "drivers")!.run({ driverId: driver.id }, 100);
    expect(report.rows[0]).toMatchObject({ delivered: 3, failed: 1, usd: "75.00", lbp: "900000", diffs: 1, loaded: 5 });
    expect(await custodyIntegrity()).toMatchObject({ ok: true, total: 5 });
  });

  it("What confirming does once posting is approved (this test process only)", async () => {
    process.env.FINANCE_POSTING_ENABLED = "true";
    try {
      const usd = await db.driverSettlement.findFirstOrThrow({ where: { driverId: driver.id, currency: "USD", status: "OPEN" } });
      // The driver hands over USD 70 of the 75 collected: partial payment, shortage 5.
      await expect(confirmSettlement(acct, usd.id, { received: "70.00" })).rejects.toThrow(/explain the difference/);
      expect(await confirmSettlement(acct, usd.id, { received: "70.00", note: "Short 5, to be recovered" })).toEqual({ expected: "75.00", received: "70.00", difference: "-5.00" });
      await expect(confirmSettlement(acct, usd.id, { received: "70.00", note: "again" })).rejects.toThrow(/already confirmed/); // no duplicate payment
      const t = await driverToday(driver);
      expect(t.codHeld).toEqual([{ currency: "LBP", amount: "900000.00", count: 1 }]); // USD cash held is cleared, LBP untouched
      expect((await driverBalances()).find((b) => b.driverId === driver.id && b.currency === "USD")!.owes.toStorage()).toBe("5.00"); // the shortage stays on the driver
      expect(await order(o.full.id)).toMatchObject({ codStatus: "SETTLED" });
    } finally {
      delete process.env.FINANCE_POSTING_ENABLED;
    }
  });
});
