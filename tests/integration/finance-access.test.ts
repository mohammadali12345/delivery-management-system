// Regression: merchant money (ledger balance, statement, eligible COD, advances) is visible only
// to finance roles (accounting.view) and to the merchant itself — enforced on the server.
import { beforeEach, describe, expect, it } from "vitest";
import type { Role } from "@/generated/prisma/enums";
import { ForbiddenError, UnauthenticatedError } from "@/server/auth/guard";
import { merchantFinancials } from "@/server/modules/merchants/service";
import { authorizeMerchantFinance, canViewMerchantFinance } from "@/server/modules/finance/access";
import { listDrivers } from "@/server/modules/drivers/queries";
import { db } from "@/server/db";
import { asActor, makeMerchant, makeOrders, makeUser, makeZone, resetDb, type TestActor } from "../helpers";

const ALLOWED: Role[] = ["SUPER_ADMIN", "OPS_MANAGER", "ACCOUNTANT"];
const DENIED: Role[] = ["DATA_ENTRY", "PICKUP", "WAREHOUSE", "DRIVER"];

let merchant: { id: string }, other: { id: string };
const actors = new Map<Role, TestActor>();
let ownMerchant: TestActor;

beforeEach(async () => {
  await resetDb();
  merchant = await makeMerchant("FA");
  other = await makeMerchant("FB");
  actors.clear();
  for (const role of [...ALLOWED, ...DENIED]) actors.set(role, asActor(await makeUser(role)));
  ownMerchant = asActor(await makeUser("MERCHANT", merchant.id));
});

describe("Merchant financial overview (merchantFinancials)", () => {
  it.each(ALLOWED)("%s can load it", async (role) => {
    const fin = await merchantFinancials(actors.get(role)!, merchant.id);
    expect(fin).toHaveProperty("ledgerBalances");
    expect(fin).toHaveProperty("eligible");
  });

  it.each(DENIED)("%s is refused by the server", async (role) => {
    await expect(merchantFinancials(actors.get(role)!, merchant.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("a merchant cannot load the staff financial overview, not even its own", async () => {
    await expect(merchantFinancials(ownMerchant, merchant.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("an anonymous call is refused", async () => {
    await expect(merchantFinancials(null, merchant.id)).rejects.toBeInstanceOf(UnauthenticatedError);
  });
});

describe("Merchant statement access (authorizeMerchantFinance)", () => {
  it.each(ALLOWED)("%s may read any merchant's statement", (role) => {
    expect(canViewMerchantFinance(actors.get(role)!, merchant.id)).toBe(true);
    expect(() => authorizeMerchantFinance(actors.get(role)!, other.id)).not.toThrow();
  });

  it.each(DENIED)("%s may not", (role) => {
    expect(canViewMerchantFinance(actors.get(role)!, merchant.id)).toBe(false);
    expect(() => authorizeMerchantFinance(actors.get(role)!, merchant.id)).toThrow(ForbiddenError);
  });

  it("a merchant may read its own statement only", () => {
    expect(canViewMerchantFinance(ownMerchant, merchant.id)).toBe(true);
    expect(canViewMerchantFinance(ownMerchant, other.id)).toBe(false);
    expect(() => authorizeMerchantFinance(ownMerchant, other.id)).toThrow(ForbiddenError);
  });

  it("nobody anonymous", () => {
    expect(canViewMerchantFinance(null, merchant.id)).toBe(false);
    expect(() => authorizeMerchantFinance(null, merchant.id)).toThrow(UnauthenticatedError);
  });
});

describe("Driver cash held (listDrivers)", () => {
  let driverId: string;
  beforeEach(async () => {
    const zone = await makeZone();
    const driver = await makeUser("DRIVER");
    driverId = driver.id;
    const [o] = await makeOrders(1, { merchantId: merchant.id, zoneId: zone.id, createdById: actors.get("SUPER_ADMIN")!.id, cod: "40.00" });
    await db.order.update({ where: { id: o!.id }, data: { driverId, status: "DELIVERED", codStatus: "HELD_BY_DRIVER", codCollected: "40.00", deliveredAt: new Date() } });
  });

  it.each(ALLOWED)("%s receives the cash each driver holds", async (role) => {
    const row = (await listDrivers(actors.get(role)!)).find((d) => d.id === driverId)!;
    expect(row.codHeld).toEqual([{ currency: "USD", amount: "40.00" }]);
  });

  it.each(["DATA_ENTRY", "PICKUP", "WAREHOUSE", "DRIVER"] as Role[])("%s never receives it from the server", async (role) => {
    const row = (await listDrivers(actors.get(role)!)).find((d) => d.id === driverId)!;
    expect(row.codHeld).toBeNull();
    expect(row.activeLoad).toBeTypeOf("number"); // operational data stays available
  });
});
