// Code-defined permission matrix (docs/USER_ROLES.md). Pure data so it can be used
// by server guards (authoritative) and by navigation (cosmetic only).
import type { Role } from "@/generated/prisma/enums";

export const PERMISSIONS = [
  "dashboard.view",
  "orders.view.all",
  "orders.view.assigned",
  "orders.view.own_merchant",
  "orders.create",
  "orders.edit",
  "orders.edit_financial",
  "orders.cancel",
  "merchants.view",
  "merchants.manage",
  "pickup.view",
  "pickup.scan",
  "warehouse.view",
  "warehouse.scan",
  "dispatch.view",
  "dispatch.manage",
  "drivers.view",
  "delivery.update",
  "returns.view",
  "returns.scan",
  "returns.handover",
  /** Supervisor decision on a missing package: found (back in the warehouse) or lost. */
  "missing.resolve",
  /** Undo a delivery recorded by mistake, before its cash is settled. */
  "delivery.correct",
  "accounting.view",
  "accounting.advances",
  "accounting.settlements",
  "accounting.adjustments.approve",
  "ledger.post",
  "reports.view",
  "users.view",
  "users.manage",
  "settings.view",
  "settings.manage",
  "fees.manage",
  "audit.view",
  "portal.access",
  "driver_app.access",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ALL = PERMISSIONS.filter((p) => p !== "portal.access" && p !== "driver_app.access");

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  SUPER_ADMIN: ALL,
  OPS_MANAGER: [
    "dashboard.view", "orders.view.all", "orders.create", "orders.edit", "orders.edit_financial", "orders.cancel",
    "merchants.view", "merchants.manage", "pickup.view", "pickup.scan", "warehouse.view", "warehouse.scan",
    "dispatch.view", "dispatch.manage", "drivers.view", "delivery.update", "returns.view", "returns.scan", "returns.handover",
    "missing.resolve", "delivery.correct", "accounting.view", "reports.view", "users.view", "users.manage", "settings.view", "audit.view",
  ],
  DATA_ENTRY: ["dashboard.view", "orders.view.all", "orders.create", "orders.edit", "merchants.view"],
  PICKUP: ["dashboard.view", "orders.view.assigned", "pickup.view", "pickup.scan", "returns.view", "returns.handover"],
  WAREHOUSE: [
    "dashboard.view", "orders.view.all", "warehouse.view", "warehouse.scan", "dispatch.view",
    "dispatch.manage", "returns.view", "returns.scan", "returns.handover", "drivers.view",
  ],
  DRIVER: ["driver_app.access", "orders.view.assigned", "delivery.update"],
  ACCOUNTANT: [
    "dashboard.view", "orders.view.all", "merchants.view", "drivers.view", "accounting.view",
    "accounting.advances", "accounting.settlements", "ledger.post", "reports.view", "settings.view", "audit.view",
  ],
  MERCHANT: ["portal.access", "orders.view.own_merchant"],
};

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: "Super Admin",
  OPS_MANAGER: "Operations Manager",
  DATA_ENTRY: "Data Entry",
  PICKUP: "Pickup Employee",
  WAREHOUSE: "Warehouse Employee",
  DRIVER: "Driver",
  ACCOUNTANT: "Accountant",
  MERCHANT: "Merchant",
};

// ── Editable permissions ───────────────────────────────────────────────────
// ROLE_PERMISSIONS above are the secure defaults. A Super Admin may change the
// permissions of the staff roles below (stored in role_permission_sets and applied
// on the server for every request). Super Admin, Driver and Merchant are fixed, and
// so are the permissions that decide *which* orders a role sees and which app it
// uses: those follow the role itself.

/** Roles whose permissions a Super Admin may change. */
export const EDITABLE_ROLES = ["OPS_MANAGER", "DATA_ENTRY", "PICKUP", "WAREHOUSE", "ACCOUNTANT"] as const satisfies readonly Role[];
export type EditableRole = (typeof EDITABLE_ROLES)[number];

/** Permissions that always keep their default value (order scope and app access). */
export const LOCKED_PERMISSIONS: readonly Permission[] = ["orders.view.all", "orders.view.assigned", "orders.view.own_merchant", "portal.access", "driver_app.access"];

export function isEditableRole(role: Role): role is EditableRole {
  return (EDITABLE_ROLES as readonly Role[]).includes(role);
}

/** The effective permission list for a role given a stored set (locked ones keep their default). */
export function resolveRolePermissions(role: Role, stored: readonly string[] | null | undefined): Permission[] {
  const defaults = ROLE_PERMISSIONS[role];
  if (!stored || !isEditableRole(role)) return [...defaults];
  const wanted = new Set(stored);
  return PERMISSIONS.filter((p) => (LOCKED_PERMISSIONS.includes(p) ? defaults.includes(p) : wanted.has(p)));
}

let active: Record<Role, readonly Permission[]> = ROLE_PERMISSIONS;

/** Server only: applies the stored role permissions (called on every request by the auth guard). */
export function applyRolePermissions(stored: Partial<Record<Role, readonly string[]>>) {
  const next = { ...ROLE_PERMISSIONS } as Record<Role, readonly Permission[]>;
  for (const role of EDITABLE_ROLES) if (stored[role]) next[role] = resolveRolePermissions(role, stored[role]);
  active = next;
}

/** Effective permissions of a role (defaults plus any Super Admin changes). */
export function rolePermissions(role: Role): readonly Permission[] {
  return active[role];
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return active[role].includes(permission);
}

/** Where each role lands after login. */
export function homeFor(role: Role): string {
  if (role === "DRIVER") return "/driver";
  if (role === "MERCHANT") return "/portal";
  return "/dashboard";
}

export function canViewAnyOrders(role: Role) {
  return (["orders.view.all", "orders.view.assigned", "orders.view.own_merchant"] as const).some((p) =>
    hasPermission(role, p),
  );
}
