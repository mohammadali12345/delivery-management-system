// Phase 5 — merchant advances, adjustments, driver settlements and statements,
// against real PostgreSQL.
//
// Posting is OFF by default (policies unconfirmed): the first block proves that
// nothing can post. The "illustrative policy" blocks switch posting on for the
// test process only, to prove the mechanics (exact decimals, idempotency, double-
// posting prevention, reconciliation) using the PROPOSED defaults. They are NOT
// confirmed business rules.
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/auth/guard";
import { getAccountBalance, ledgerIntegrity } from "@/server/ledger/ledger";
import { PostingDisabledError, FinanceError } from "@/server/modules/finance/common";
import { approveAdvance, createAdvanceDraft, discardDraft, recordAdvancePayment, removeFromDraft } from "@/server/modules/finance/advances";
import { approveAdjustment, rejectAdjustment, requestAdjustment } from "@/server/modules/finance/adjustments";
import { confirmSettlement, openSettlement, voidSettlement } from "@/server/modules/finance/settlements";
import { financeChecks, merchantStatement } from "@/server/modules/finance/statements";
import { cancelOrder } from "@/server/modules/delivery/service";
import { asActor, makeMerchant, makeOrders, makeUser, makeZone, resetDb, type TestActor } from "../helpers";

let accountant: TestActor, admin: TestActor, ops: TestActor, driver: TestActor, dataEntry: TestActor, warehouse: TestActor;
let merchant: { id: string }, zone: { id: string };

/** Orders verified in the warehouse (finance flag ELIGIBLE). Custody is not exercised here. */
async function eligible(n: number, opts: { cod?: string; fee?: string; currency?: "USD" | "LBP" } = {}) {
  const orders = await makeOrders(n, { merchantId: merchant.id, zoneId: zone.id, createdById: dataEntry.id, ...opts });
  await db.order.updateMany({ where: { id: { in: orders.map((o) => o.id) } }, data: { status: "IN_WAREHOUSE", merchantFinStatus: "ELIGIBLE" } });
  return orders;
}

/** Delivered orders whose cash the driver holds. */
async function delivered(amounts: string[]) {
  const orders = await makeOrders(amounts.length, { merchantId: merchant.id, zoneId: zone.id, createdById: dataEntry.id });
  for (const [i, o] of orders.entries()) {
    await db.order.update({ where: { id: o.id }, data: { status: "DELIVERED", codStatus: "HELD_BY_DRIVER", codCollected: amounts[i]!, driverId: driver.id, deliveredAt: new Date() } });
  }
  return orders;
}

const pay = (advanceId: string, amount: string, id = randomUUID()) => recordAdvancePayment(accountant, advanceId, { amount, method: "CASH", clientPaymentId: id });

beforeEach(async () => {
  await resetDb();
  delete process.env.FINANCE_POSTING_ENABLED;
  accountant = asActor(await makeUser("ACCOUNTANT"));
  admin = asActor(await makeUser("SUPER_ADMIN"));
  ops = asActor(await makeUser("OPS_MANAGER"));
  driver = asActor(await makeUser("DRIVER"));
  dataEntry = asActor(await makeUser("DATA_ENTRY"));
  warehouse = asActor(await makeUser("WAREHOUSE"));
  merchant = await makeMerchant("FIN");
  zone = await makeZone();
});
afterEach(() => {
  delete process.env.FINANCE_POSTING_ENABLED;
});

describe("Posting is disabled until the policies are confirmed", () => {
  it("allows drafts and settlement preparation but refuses every posting step", async () => {
    await eligible(3);
    const draft = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" });
    expect(draft).toMatchObject({ orders: 3, gross: "150.00", fees: "15.00", net: "135.00" });
    await expect(approveAdvance(accountant, draft.id)).rejects.toBeInstanceOf(PostingDisabledError);

    await delivered(["50"]);
    const s = await openSettlement(accountant, { driverId: driver.id, currency: "USD" });
    await expect(confirmSettlement(accountant, s.id, { received: "50" })).rejects.toBeInstanceOf(PostingDisabledError);

    const adj = await requestAdjustment(accountant, { merchantId: merchant.id, currency: "USD", type: "RETURN_FEE", amount: "3", reason: "Test fee" });
    await expect(approveAdjustment(admin, adj.id)).rejects.toBeInstanceOf(PostingDisabledError);

    expect(await db.journalEntry.count()).toBe(0);
    expect(await db.ledgerLine.count()).toBe(0);
  });

  it("restricts finance to accounting roles", async () => {
    await eligible(1);
    await expect(createAdvanceDraft(ops, { merchantId: merchant.id, currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createAdvanceDraft(warehouse, { merchantId: merchant.id, currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(openSettlement(driver, { driverId: driver.id, currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(requestAdjustment(dataEntry, { merchantId: merchant.id, currency: "USD", type: "RETURN_FEE", amount: "1", reason: "nope" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("Advance drafts (calculation only)", () => {
  it("uses exact decimals, keeps USD and LBP apart, and allows one draft per merchant and currency", async () => {
    await eligible(3, { cod: "10.10", fee: "3.33" });
    await eligible(2, { cod: "150000", fee: "50000", currency: "LBP" });
    const usd = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" });
    expect(usd).toMatchObject({ orders: 3, gross: "30.30", fees: "9.99", net: "20.31" });
    const lbp = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "LBP" });
    expect(lbp).toMatchObject({ orders: 2, gross: "300000.00", fees: "100000.00" });
    await expect(createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" })).rejects.toBeInstanceOf(FinanceError);
    expect(await db.order.count({ where: { merchantFinStatus: "IN_ADVANCE_DRAFT" } })).toBe(5);
  });

  it("removes orders, discards drafts, and takes a cancelled order out of its draft", async () => {
    const orders = await eligible(4, { cod: "20", fee: "5" });
    const d = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" });
    await removeFromDraft(accountant, d.id, { orderIds: [orders[0]!.id], reason: "Customer dispute" });
    let adv = await db.merchantAdvance.findUniqueOrThrow({ where: { id: d.id } });
    expect(adv.grossCod.toString()).toBe("60");
    expect((await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } })).merchantFinStatus).toBe("ELIGIBLE");

    await cancelOrder(ops, { orderId: orders[1]!.id, reason: "Merchant asked to cancel" });
    adv = await db.merchantAdvance.findUniqueOrThrow({ where: { id: d.id } });
    expect(adv.grossCod.toString()).toBe("40");
    expect((await db.order.findUniqueOrThrow({ where: { id: orders[1]!.id } })).merchantFinStatus).toBe("NOT_ELIGIBLE");

    await discardDraft(accountant, d.id, "Recalculate tomorrow");
    expect((await db.merchantAdvance.findUniqueOrThrow({ where: { id: d.id } })).status).toBe("VOIDED");
    expect(await db.order.count({ where: { merchantFinStatus: "ELIGIBLE" } })).toBe(3);
    // A new draft can include them again.
    expect((await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" })).orders).toBe(3);
  });

  it("never puts an order into two active advances, even when drafts race", async () => {
    await eligible(5);
    const r = await Promise.allSettled([
      createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" }),
      createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" }),
    ]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await db.merchantAdvanceItem.count({ where: { active: true } })).toBe(5);
  });
});

describe("Illustrative policy — advances (NOT confirmed business rules)", () => {
  beforeEach(() => {
    process.env.FINANCE_POSTING_ENABLED = "true";
  });

  it("worked example 5.1: 100 orders, $7,000 COD, $5 fee → approve, pay $4,000 then $2,500", async () => {
    await eligible(100, { cod: "70.00", fee: "5.00" });
    const d = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" });
    expect(d).toMatchObject({ gross: "7000.00", fees: "500.00", net: "6500.00" });
    const a = await approveAdvance(accountant, d.id);
    expect(a.net).toBe("6500.00");
    await expect(approveAdvance(accountant, d.id)).rejects.toBeInstanceOf(FinanceError);
    expect(await db.journalEntry.count()).toBe(1);

    const merchantAcc = await db.account.findFirstOrThrow({ where: { type: "MERCHANT", ownerId: merchant.id } });
    expect((await getAccountBalance(merchantAcc.id)).toStorage()).toBe("-6500.00"); // we owe $6,500

    const p1 = randomUUID();
    await pay(d.id, "4000", p1);
    expect((await pay(d.id, "4000", p1)).replay).toBe(true); // retried request
    expect((await db.merchantAdvance.findUniqueOrThrow({ where: { id: d.id } })).status).toBe("PARTIALLY_PAID");
    await expect(pay(d.id, "2500.01")).rejects.toThrow(/Overpayment/);
    await pay(d.id, "2500");
    const done = await db.merchantAdvance.findUniqueOrThrow({ where: { id: d.id } });
    expect(done).toMatchObject({ status: "PAID" });
    expect(done.paidAmount.toString()).toBe("6500");
    expect((await getAccountBalance(merchantAcc.id)).toStorage()).toBe("0.00");
    expect(await db.order.count({ where: { merchantFinStatus: "ADVANCE_PAID" } })).toBe(100);
    expect((await ledgerIntegrity()).every((l) => l.balanced)).toBe(true);
    expect((await financeChecks()).ok).toBe(true);

    // Payments and approved items are permanent records.
    await expect(db.$executeRaw`UPDATE advance_payments SET amount = 1`).rejects.toThrow();
    await expect(db.$executeRaw`UPDATE merchant_advance_items SET "codAmount" = 1 WHERE "advanceId" = ${d.id}`).rejects.toThrow();
  });

  it("never pays more than the net when payments race", async () => {
    await eligible(2, { cod: "55", fee: "5" });
    const d = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" });
    await approveAdvance(accountant, d.id); // net $100
    const r = await Promise.allSettled([pay(d.id, "60"), pay(d.id, "60"), pay(d.id, "60")]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const adv = await db.merchantAdvance.findUniqueOrThrow({ where: { id: d.id } });
    expect(adv.paidAmount.toString()).toBe("60");
    expect(await db.advancePayment.count()).toBe(1);
  });

  it("posts an approval once even when approved twice at the same time", async () => {
    await eligible(3);
    const d = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" });
    const r = await Promise.allSettled([approveAdvance(accountant, d.id), approveAdvance(accountant, d.id)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await db.journalEntry.count({ where: { type: "ADVANCE_APPROVED" } })).toBe(1);
  });

  it("worked example 5.2: cancellation after advance, adjustment offset against the next advance", async () => {
    const [first] = await eligible(1, { cod: "105", fee: "5" });
    const d1 = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" });
    await approveAdvance(accountant, d1.id);
    await pay(d1.id, "100");

    await cancelOrder(ops, { orderId: first!.id, reason: "Customer refused" });
    expect((await db.order.findUniqueOrThrow({ where: { id: first!.id } })).merchantFinStatus).toBe("ADJUSTMENT_PENDING");
    expect(await db.journalEntry.count({ where: { type: "ADJUSTMENT" } })).toBe(0); // nothing automatic

    // Fee-waived illustration: the merchant owes back exactly the $100 advanced.
    const adj = await requestAdjustment(accountant, { merchantId: merchant.id, currency: "USD", type: "CANCELLATION_REVERSAL", amount: "100", reason: "Order cancelled after advance", orderId: first!.id });
    await expect(approveAdjustment(accountant, adj.id)).rejects.toBeInstanceOf(ForbiddenError); // not the requester, and accountant lacks approval
    await approveAdjustment(admin, adj.id, "Agreed with merchant");
    expect((await db.order.findUniqueOrThrow({ where: { id: first!.id } })).merchantFinStatus).toBe("ADJUSTED");

    await eligible(10, { cod: "100", fee: "10" }); // COD $1,000, fees $100
    const d2 = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" });
    await expect(approveAdvance(accountant, d2.id, { offsets: [{ adjustmentId: adj.id, amount: "100.01" }] })).rejects.toThrow(/exceeds/);
    const a2 = await approveAdvance(accountant, d2.id, { offsets: [{ adjustmentId: adj.id, amount: "100" }] });
    expect(a2.net).toBe("800.00");
    expect((await db.financialAdjustment.findUniqueOrThrow({ where: { id: adj.id } })).status).toBe("FULLY_OFFSET");
    await pay(d2.id, "800");

    const merchantAcc = await db.account.findFirstOrThrow({ where: { type: "MERCHANT", ownerId: merchant.id } });
    expect((await getAccountBalance(merchantAcc.id)).toStorage()).toBe("0.00");
    const st = await merchantStatement(merchant.id, "USD");
    expect(st.closing.toStorage()).toBe("0.00");
    expect(st.lines.length).toBeGreaterThan(0);
    expect((await financeChecks()).ok).toBe(true);
  });

  it("requires a different person to approve or reject an adjustment", async () => {
    const adj = await requestAdjustment(admin, { merchantId: merchant.id, currency: "USD", type: "MANUAL_CREDIT", amount: "12.50", reason: "Goodwill credit", counterAccount: "WRITE_OFF" });
    await expect(approveAdjustment(admin, adj.id)).rejects.toBeInstanceOf(ForbiddenError);
    const other = asActor(await makeUser("SUPER_ADMIN"));
    await rejectAdjustment(other, adj.id, "Not agreed");
    expect((await db.financialAdjustment.findUniqueOrThrow({ where: { id: adj.id } })).status).toBe("REJECTED");
    expect(await db.journalEntry.count()).toBe(0);
  });
});

describe("Illustrative policy — driver settlements (NOT confirmed business rules)", () => {
  beforeEach(() => {
    process.env.FINANCE_POSTING_ENABLED = "true";
  });

  it("worked example 5.3: expected cash vs cash received, shortage carried on the driver", async () => {
    await delivered(["100.00", "250.50", "49.50"]); // $400
    const s = await openSettlement(accountant, { driverId: driver.id, currency: "USD" });
    expect(s).toMatchObject({ deliveries: 3, expected: "400.00" });
    await expect(openSettlement(accountant, { driverId: driver.id, currency: "USD" })).rejects.toBeInstanceOf(FinanceError);
    await expect(confirmSettlement(accountant, s.id, { received: "350" })).rejects.toThrow(/explain/);
    const r = await confirmSettlement(accountant, s.id, { received: "350", note: "Driver short $50, will repay" });
    expect(r).toMatchObject({ expected: "400.00", received: "350.00", difference: "-50.00" });
    await expect(confirmSettlement(accountant, s.id, { received: "350", note: "again" })).rejects.toBeInstanceOf(FinanceError);

    const driverAcc = await db.account.findFirstOrThrow({ where: { type: "DRIVER", ownerId: driver.id } });
    expect((await getAccountBalance(driverAcc.id)).toStorage()).toBe("50.00"); // shortage owed by the driver
    expect(await db.order.count({ where: { codStatus: "SETTLED" } })).toBe(3);
    expect((await ledgerIntegrity()).every((l) => l.balanced)).toBe(true);

    // Nothing left to settle; new deliveries go into a new settlement.
    await expect(openSettlement(accountant, { driverId: driver.id, currency: "USD" })).rejects.toThrow(/no unsettled/);
    await delivered(["20"]);
    const s2 = await openSettlement(accountant, { driverId: driver.id, currency: "USD" });
    expect(s2.expected).toBe("20.00");
    await voidSettlement(accountant, s2.id, "Driver left early");
    expect((await openSettlement(accountant, { driverId: driver.id, currency: "USD" })).expected).toBe("20.00");
  });
});
