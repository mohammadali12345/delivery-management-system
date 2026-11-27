// Editable role permissions: only a Super Admin changes them, only staff roles, the
// change is enforced by the server for every check, and the defaults are restorable.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { applyRolePermissions, hasPermission, ROLE_PERMISSIONS, rolePermissions } from "@/domain/permissions";
import { ForbiddenError } from "@/server/auth/guard";
import { db } from "@/server/db";
import { createAdvanceDraft } from "@/server/modules/finance/advances";
import { merchantFinancials } from "@/server/modules/merchants/service";
import { createOrder } from "@/server/modules/orders/service";
import { listDrivers } from "@/server/modules/drivers/queries";
import { loadRolePermissions, PermissionsError, resetRolePermissions, updateRolePermissions } from "@/server/modules/settings/permissions";
import { createUser } from "@/server/modules/users/service";
import { asActor, makeMerchant, makeUser, makeZone, resetDb, type TestActor } from "../helpers";

let admin: TestActor, ops: TestActor, entry: TestActor, acct: TestActor, wh: TestActor, merchant: { id: string }, zone: { id: string };

beforeEach(async () => {
  await resetDb();
  await db.rolePermissionSet.deleteMany();
  applyRolePermissions({});
  admin = asActor(await makeUser("SUPER_ADMIN"));
  ops = asActor(await makeUser("OPS_MANAGER"));
  entry = asActor(await makeUser("DATA_ENTRY"));
  acct = asActor(await makeUser("ACCOUNTANT"));
  wh = asActor(await makeUser("WAREHOUSE"));
  merchant = await makeMerchant("PRM");
  zone = await makeZone();
});
afterAll(async () => {
  await db.rolePermissionSet.deleteMany();
  applyRolePermissions({});
});

const without = (role: keyof typeof ROLE_PERMISSIONS, p: string) => ROLE_PERMISSIONS[role].filter((x) => x !== p);

describe("Who may change permissions", () => {
  it.each(["OPS_MANAGER", "DATA_ENTRY", "PICKUP", "WAREHOUSE", "ACCOUNTANT", "DRIVER", "MERCHANT"] as const)("%s is refused by the server", async (role) => {
    const actor = role === "MERCHANT" ? asActor(await makeUser(role, merchant.id)) : asActor(await makeUser(role));
    await expect(updateRolePermissions(actor, { role: "DATA_ENTRY", permissions: [...ROLE_PERMISSIONS.DATA_ENTRY, "accounting.view"] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(resetRolePermissions(actor, "DATA_ENTRY")).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.rolePermissionSet.count()).toBe(0);
  });

  it("an Ops Manager cannot grant its own role more (no self-escalation)", async () => {
    await expect(updateRolePermissions(ops, { role: "OPS_MANAGER", permissions: [...ROLE_PERMISSIONS.OPS_MANAGER, "fees.manage", "accounting.settlements"] })).rejects.toBeInstanceOf(ForbiddenError);
    expect(hasPermission("OPS_MANAGER", "fees.manage")).toBe(false);
  });

  it("an Ops Manager with users.manage still cannot create a Super Admin", async () => {
    const r = await createUser(ops, { name: "Sneaky", email: "sneaky@test.local", role: "SUPER_ADMIN", password: "a-long-password-123" });
    expect(r).toMatchObject({ ok: false, error: "Only a Super Admin can create Super Admins" });
    expect(r.ok).toBe(false);
  });

  it("Super Admin, Driver and Merchant are fixed; unknown permissions are rejected", async () => {
    await expect(updateRolePermissions(admin, { role: "SUPER_ADMIN" as never, permissions: [] })).rejects.toThrow();
    await expect(updateRolePermissions(admin, { role: "DRIVER" as never, permissions: ["orders.view.all"] as never })).rejects.toThrow();
    await expect(updateRolePermissions(admin, { role: "DATA_ENTRY", permissions: ["godmode"] as never })).rejects.toThrow();
    await expect(resetRolePermissions(admin, "MERCHANT")).rejects.toBeInstanceOf(PermissionsError);
    expect(rolePermissions("SUPER_ADMIN")).toEqual(ROLE_PERMISSIONS.SUPER_ADMIN);
  });
});

describe("A Super Admin change is enforced by the server", () => {
  it("granting accounting.view lets Data Entry load merchant finances; removing it refuses again", async () => {
    await expect(merchantFinancials(entry, merchant.id)).rejects.toBeInstanceOf(ForbiddenError);
    await updateRolePermissions(admin, { role: "DATA_ENTRY", permissions: [...ROLE_PERMISSIONS.DATA_ENTRY, "accounting.view"] });
    await expect(merchantFinancials(entry, merchant.id)).resolves.toHaveProperty("ledgerBalances");
    await resetRolePermissions(admin, "DATA_ENTRY");
    await expect(merchantFinancials(entry, merchant.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("removing orders.create stops Data Entry from creating orders", async () => {
    await updateRolePermissions(admin, { role: "DATA_ENTRY", permissions: without("DATA_ENTRY", "orders.create") });
    await expect(createOrder(entry, { merchantId: merchant.id, barcode: "P-1", customerName: "X", phone: "03 123 456", address: "A street", zoneId: zone.id, codAmount: "10", currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("removing accounting.advances stops the Accountant preparing advances", async () => {
    await updateRolePermissions(admin, { role: "ACCOUNTANT", permissions: without("ACCOUNTANT", "accounting.advances") });
    await expect(createAdvanceDraft(acct, { merchantId: merchant.id, currency: "USD" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("financial information follows accounting.view: Warehouse sees driver cash only once granted", async () => {
    const d = await makeUser("DRIVER");
    expect((await listDrivers(wh)).find((x) => x.id === d.id)!.codHeld).toBeNull();
    await updateRolePermissions(admin, { role: "WAREHOUSE", permissions: [...ROLE_PERMISSIONS.WAREHOUSE, "accounting.view"] });
    expect((await listDrivers(wh)).find((x) => x.id === d.id)!.codHeld).not.toBeNull();
  });

  it("order scope and app access are locked to the role", async () => {
    const r = await updateRolePermissions(admin, { role: "WAREHOUSE", permissions: without("WAREHOUSE", "orders.view.all").concat("portal.access") });
    expect(r.permissions).toContain("orders.view.all");
    expect(r.permissions).not.toContain("portal.access");
  });

  it("is stored, audited, and reloaded from the database (survives a restart)", async () => {
    await updateRolePermissions(admin, { role: "PICKUP", permissions: without("PICKUP", "returns.handover") });
    expect(await db.auditLog.count({ where: { action: "permissions.update", entityId: "PICKUP" } })).toBe(1);
    applyRolePermissions({}); // simulate a fresh process
    expect(hasPermission("PICKUP", "returns.handover")).toBe(true);
    await loadRolePermissions();
    expect(hasPermission("PICKUP", "returns.handover")).toBe(false);
  });
});
