// Balance payments: driver repays a carried shortage, merchant repays what they
// owe, merchant credit paid out. Posting is OFF by default; the illustrative block
// switches it on for this test process only (proposed policies, not confirmed).
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/auth/guard";
import { getAccountBalance, ledgerIntegrity, accountCode } from "@/server/ledger/ledger";
import { FinanceError, PostingDisabledError } from "@/server/modules/finance/common";
import { approveAdjustment, requestAdjustment } from "@/server/modules/finance/adjustments";
import { approveAdvance, createAdvanceDraft } from "@/server/modules/finance/advances";
import { confirmSettlement, openSettlement } from "@/server/modules/finance/settlements";
import { recordBalancePayment, type BalancePaymentInput } from "@/server/modules/finance/balances";
import { financeChecks, merchantStatement } from "@/server/modules/finance/statements";
import { asActor, makeMerchant, makeOrders, makeUser, makeZone, resetDb, type TestActor } from "../helpers";

let accountant: TestActor, admin: TestActor, ops: TestActor, driver: TestActor, dataEntry: TestActor;
let merchant: { id: string }, zone: { id: string };

const pay = (a: TestActor, p: Partial<BalancePaymentInput> & Pick<BalancePaymentInput, "kind" | "partyId" | "amount">) =>
  recordBalancePayment(a, { currency: "USD", method: "CASH", note: "Test payment", clientPaymentId: randomUUID(), ...p });

const balance = async (type: "DRIVER" | "MERCHANT", owner: string) => {
  const acc = await db.account.findUniqueOrThrow({ where: { code: accountCode(type, "USD", owner) } });
  return (await getAccountBalance(acc.id)).toStorage();
};

/** A driver who handed over $20 less than collected (illustrative shortage). */
async function driverShortOf20() {
  const orders = await makeOrders(2, { merchantId: merchant.id, zoneId: zone.id, createdById: dataEntry.id });
  for (const o of orders) await db.order.update({ where: { id: o.id }, data: { status: "DELIVERED", codStatus: "HELD_BY_DRIVER", codCollected: "50", driverId: driver.id, deliveredAt: new Date() } });
  const s = await openSettlement(accountant, { driverId: driver.id, currency: "USD" });
  await confirmSettlement(accountant, s.id, { received: "80", note: "Driver short by 20" });
}

beforeEach(async () => {
  await resetDb();
  delete process.env.FINANCE_POSTING_ENABLED;
  accountant = asActor(await makeUser("ACCOUNTANT"));
  admin = asActor(await makeUser("SUPER_ADMIN"));
  ops = asActor(await makeUser("OPS_MANAGER"));
  driver = asActor(await makeUser("DRIVER"));
  dataEntry = asActor(await makeUser("DATA_ENTRY"));
  merchant = await makeMerchant("BAL");
  zone = await makeZone();
});
afterEach(() => {
  delete process.env.FINANCE_POSTING_ENABLED;
});

describe("Balance payments", () => {
  it("are refused while posting is disabled, and limited to accounting roles", async () => {
    await expect(pay(accountant, { kind: "DRIVER_REPAYMENT", partyId: driver.id, amount: "5" })).rejects.toBeInstanceOf(PostingDisabledError);
    process.env.FINANCE_POSTING_ENABLED = "true";
    await expect(pay(ops, { kind: "DRIVER_REPAYMENT", partyId: driver.id, amount: "5" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(pay(driver, { kind: "MERCHANT_PAYOUT", partyId: merchant.id, amount: "5" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.journalEntry.count()).toBe(0);
  });
});

describe("Balance payments — illustrative policy (posting on for this test only)", () => {
  beforeEach(() => {
    process.env.FINANCE_POSTING_ENABLED = "true";
  });

  it("a driver repays a carried shortage: only up to what is owed, once per payment id", async () => {
    await driverShortOf20();
    expect(await balance("DRIVER", driver.id)).toBe("20.00");

    await expect(pay(accountant, { kind: "DRIVER_REPAYMENT", partyId: driver.id, amount: "25" })).rejects.toThrow(/at most \$20\.00/);
    const id = randomUUID();
    const first = await pay(accountant, { kind: "DRIVER_REPAYMENT", partyId: driver.id, amount: "12.50", clientPaymentId: id });
    const replay = await pay(accountant, { kind: "DRIVER_REPAYMENT", partyId: driver.id, amount: "12.50", clientPaymentId: id });
    expect(replay).toMatchObject({ replay: true, journalId: first.journalId });
    expect(await balance("DRIVER", driver.id)).toBe("7.50");

    // Racing repayments of the remaining 7.50: only one can pass.
    const r = await Promise.allSettled([1, 2, 3].map(() => pay(accountant, { kind: "DRIVER_REPAYMENT", partyId: driver.id, amount: "7.50" })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await balance("DRIVER", driver.id)).toBe("0.00");
    await expect(pay(accountant, { kind: "DRIVER_REPAYMENT", partyId: driver.id, amount: "1" })).rejects.toThrow(/owes nothing/);
    expect((await financeChecks()).ok).toBe(true);
  });

  it("a merchant repays what they owe after an approved charge; payouts are refused when nothing is owed to them", async () => {
    const adj = await requestAdjustment(accountant, { merchantId: merchant.id, currency: "USD", type: "MANUAL_CHARGE", amount: "40", reason: "Packaging supplied", counterAccount: "REVENUE_DELIVERY" });
    await approveAdjustment(admin, adj.id);
    await expect(pay(accountant, { kind: "MERCHANT_PAYOUT", partyId: merchant.id, amount: "1" })).rejects.toBeInstanceOf(FinanceError);
    await pay(accountant, { kind: "MERCHANT_REPAYMENT", partyId: merchant.id, amount: "40", method: "WHISH", reference: "WH-123", note: "internal: paid at the office" });
    expect(await balance("MERCHANT", merchant.id)).toBe("0.00");
    // The merchant's statement shows the payment but not the internal note.
    const st = await merchantStatement(merchant.id, "USD");
    expect(st.closing.toStorage()).toBe("0.00");
    expect(st.lines.map((l) => l.memo).join(" ")).not.toContain("internal");
  });

  it("pays a merchant credit outside advances, but never the part an approved advance will pay", async () => {
    const orders = await makeOrders(2, { merchantId: merchant.id, zoneId: zone.id, createdById: dataEntry.id });
    await db.order.updateMany({ where: { id: { in: orders.map((o) => o.id) } }, data: { status: "IN_WAREHOUSE", merchantFinStatus: "ELIGIBLE" } });
    const draft = await createAdvanceDraft(accountant, { merchantId: merchant.id, currency: "USD" });
    await approveAdvance(accountant, draft.id); // net 90 owed through the advance
    // Owed 90, all of it through the unpaid advance → nothing payable here.
    await expect(pay(accountant, { kind: "MERCHANT_PAYOUT", partyId: merchant.id, amount: "1" })).rejects.toThrow(/outside approved advances/);

    const credit = await requestAdjustment(accountant, { merchantId: merchant.id, currency: "USD", type: "MANUAL_CREDIT", amount: "15", reason: "Goodwill credit", counterAccount: "WRITE_OFF" });
    await approveAdjustment(admin, credit.id);
    await expect(pay(accountant, { kind: "MERCHANT_PAYOUT", partyId: merchant.id, amount: "15.01" })).rejects.toThrow(/at most \$15\.00/);
    await pay(accountant, { kind: "MERCHANT_PAYOUT", partyId: merchant.id, amount: "15" });
    expect(await balance("MERCHANT", merchant.id)).toBe("-90.00"); // still owed through the advance
    expect((await ledgerIntegrity()).every((l) => l.balanced)).toBe(true);
    expect(await db.auditLog.count({ where: { action: "balance.merchant_payout" } })).toBe(1);
  });
});
