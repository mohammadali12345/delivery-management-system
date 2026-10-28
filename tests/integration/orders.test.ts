import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError, type Actor } from "@/server/auth/guard";
import { getOrder, listOrders } from "@/server/modules/orders/queries";
import { createOrder } from "@/server/modules/orders/service";
import { addFeeRule } from "@/server/modules/settings/service";
import { createUser, setUserActive } from "@/server/modules/users/service";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { makeMerchant, makeUser, makeZone, resetDb } from "../helpers";

const actor = (u: { id: string; name: string; email: string; role: Actor["role"]; merchantId: string | null }): Actor => ({
  id: u.id, name: u.name, email: u.email, role: u.role, merchantId: u.merchantId, merchantName: null,
});

let admin: Actor, dataEntry: Actor, merchantA: { id: string }, merchantB: { id: string }, zone: { id: string };
const base = () => ({ merchantId: merchantA.id, customerName: "Test Recipient", phone: "03 123 456", address: "Bldg 1, Main St.", zoneId: zone.id, codAmount: "70", currency: "USD" });

beforeEach(async () => {
  await resetDb();
  await db.$executeRawUnsafe(`SELECT setval('order_tracking_seq', 1000, false)`);
  admin = actor(await makeUser("SUPER_ADMIN"));
  dataEntry = actor(await makeUser("DATA_ENTRY"));
  merchantA = await makeMerchant("AAA");
  merchantB = await makeMerchant("BBB");
  zone = await makeZone();
  await db.feeRule.create({ data: { scope: "GLOBAL", currency: "USD", amount: "5.00", effectiveFrom: new Date(Date.now() - 86400000), createdById: admin.id } });
});

describe("order registration", () => {
  it("creates an order with normalised phone, snapshotted fee and a timeline event", async () => {
    const r = await createOrder(dataEntry, { ...base(), barcode: "AAA-0001" });
    expect(r.ok).toBe(true);
    const o = await db.order.findUniqueOrThrow({ where: { id: r.ok ? r.data.id : "" }, include: { events: true } });
    expect(o.trackingCode).toBe("DL-001000");
    expect(o.phone).toBe("+9613123456");
    expect(o.deliveryFee.toFixed(2)).toBe("5.00");
    expect(o.feeSource).toBe("GLOBAL");
    expect(o.status).toBe("REGISTERED");
    expect(o.custody).toBe("AT_MERCHANT");
    expect(o.merchantFinStatus).toBe("NOT_ELIGIBLE");
    expect(o.events).toHaveLength(1);
  });

  it("changing the default fee never alters existing orders", async () => {
    const first = await createOrder(dataEntry, { ...base(), barcode: "AAA-0001" });
    const changed = await addFeeRule(admin, { scope: "GLOBAL", currency: "USD", amount: "7" });
    expect(changed.ok).toBe(true);
    const second = await createOrder(dataEntry, { ...base(), barcode: "AAA-0002" });
    const [a, b] = await Promise.all([
      db.order.findUniqueOrThrow({ where: { id: first.ok ? first.data.id : "" } }),
      db.order.findUniqueOrThrow({ where: { id: second.ok ? second.data.id : "" } }),
    ]);
    expect(a.deliveryFee.toFixed(2)).toBe("5.00");
    expect(b.deliveryFee.toFixed(2)).toBe("7.00");
    expect(await db.feeRule.count({ where: { effectiveTo: null } })).toBe(1);
  });

  it("rejects a duplicate barcode for the same merchant but allows it for another merchant", async () => {
    expect((await createOrder(dataEntry, { ...base(), barcode: "SAME-1" })).ok).toBe(true);
    const dup = await createOrder(dataEntry, { ...base(), barcode: "SAME-1" });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.errors.barcode).toMatch(/already registered/);
    expect((await createOrder(dataEntry, { ...base(), merchantId: merchantB.id, barcode: "SAME-1" })).ok).toBe(true);
  });

  it("validates phone, money precision and requires a fee rule for the currency", async () => {
    const r = await createOrder(dataEntry, { ...base(), barcode: "X-1", phone: "12", codAmount: "10.505" });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.phone).toBeDefined();
      expect(r.errors.codAmount).toBeDefined();
    }
    const lbp = await createOrder(dataEntry, { ...base(), barcode: "X-2", currency: "LBP", codAmount: "900000" });
    expect(lbp.ok).toBe(false);
    if (!lbp.ok) expect(lbp.errors.feeOverride).toMatch(/No delivery-fee rule exists for LBP/);
  });

  it("only roles with financial permission may override the fee", async () => {
    const denied = await createOrder(dataEntry, { ...base(), barcode: "F-1", feeOverride: "3" });
    expect(denied.ok).toBe(false);
    const allowed = await createOrder(admin, { ...base(), barcode: "F-2", feeOverride: "3" });
    expect(allowed.ok).toBe(true);
    const o = await db.order.findFirstOrThrow({ where: { barcode: "F-2" } });
    expect(o.deliveryFee.toFixed(2)).toBe("3.00");
    expect(o.feeSource).toBe("OVERRIDE");
  });

  it("merchants, drivers and accountants cannot register orders", async () => {
    const m = actor(await makeUser("MERCHANT", merchantA.id));
    await expect(createOrder(m, { ...base(), barcode: "M-1" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createOrder(actor(await makeUser("DRIVER")), { ...base(), barcode: "M-2" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createOrder(actor(await makeUser("ACCOUNTANT")), { ...base(), barcode: "M-3" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("order history is append-only", async () => {
    await createOrder(dataEntry, { ...base(), barcode: "H-1" });
    await expect(db.orderEvent.updateMany({ data: { note: "rewritten" } })).rejects.toThrow(/append-only/);
    await expect(db.orderEvent.deleteMany({})).rejects.toThrow(/append-only/);
  });
});

describe("data isolation (scenario 13)", () => {
  it("a merchant user only ever sees their own orders", async () => {
    await createOrder(dataEntry, { ...base(), barcode: "A-1" });
    const other = await createOrder(dataEntry, { ...base(), merchantId: merchantB.id, barcode: "B-1" });
    const m = actor(await makeUser("MERCHANT", merchantA.id));
    const { rows, total } = await listOrders(m, { page: 1, pageSize: 50 });
    expect(total).toBe(1);
    expect(rows.every((r) => r.merchant.id === merchantA.id)).toBe(true);
    // Even an explicit filter for another merchant returns nothing.
    expect((await listOrders(m, { page: 1, pageSize: 50, merchantId: merchantB.id })).total).toBe(0);
    expect(await getOrder(m, other.ok ? other.data.id : "")).toBeNull();
  });

  it("a driver only sees orders assigned to them; pickup staff only theirs", async () => {
    const d1 = await makeUser("DRIVER");
    const d2 = await makeUser("DRIVER");
    const r = await createOrder(dataEntry, { ...base(), barcode: "D-1" });
    await db.order.update({ where: { id: r.ok ? r.data.id : "" }, data: { driverId: d1.id } });
    expect((await listOrders(actor(d1), { page: 1, pageSize: 10 })).total).toBe(1);
    expect((await listOrders(actor(d2), { page: 1, pageSize: 10 })).total).toBe(0);
    expect((await listOrders(actor(await makeUser("PICKUP")), { page: 1, pageSize: 10 })).total).toBe(0);
  });
});

describe("user administration", () => {
  it("hashes passwords with argon2 and verifies them", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(h, "correct horse battery")).toBe(true);
    expect(await verifyPassword(h, "wrong")).toBe(false);
  });

  it("enforces role rules when creating and deactivating users", async () => {
    const ops = actor(await makeUser("OPS_MANAGER"));
    const r = await createUser(ops, { name: "New Admin", email: "x@test.local", role: "SUPER_ADMIN", password: "longenough123" });
    expect(r.ok).toBe(false);
    const merchantNoLink = await createUser(admin, { name: "M", email: "m@test.local", role: "MERCHANT", password: "longenough123" });
    expect(merchantNoLink.ok).toBe(false);
    const driver = await createUser(admin, { name: "Driver", email: "d@test.local", role: "DRIVER", password: "longenough123" });
    expect(driver.ok).toBe(true);
    expect(await db.driverProfile.count()).toBe(1);
    expect((await setUserActive(admin, admin.id, false)).ok).toBe(false);
    await expect(createUser(dataEntry, { name: "x", email: "y@test.local", role: "DRIVER", password: "longenough123" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
