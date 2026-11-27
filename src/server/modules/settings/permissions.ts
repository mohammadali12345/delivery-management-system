// Role permissions edited by a Super Admin. The stored sets are applied to the
// in-process permission table on every request (getActor), so every server-side
// check — pages, actions, services — uses them. The UI only reflects them.
import "server-only";
import { z } from "zod";
import type { Role } from "@/generated/prisma/enums";
import { applyRolePermissions, EDITABLE_ROLES, isEditableRole, LOCKED_PERMISSIONS, PERMISSIONS, resolveRolePermissions, ROLE_LABELS, ROLE_PERMISSIONS, rolePermissions } from "@/domain/permissions";
import { ForbiddenError, UnauthenticatedError, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db } from "@/server/db";

export class PermissionsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermissionsError";
  }
}

/** Loads the stored role permissions and applies them. Falls back to the defaults if none are stored. */
export async function loadRolePermissions() {
  let rows: { role: Role; permissions: string[] }[] = [];
  try {
    rows = await db.rolePermissionSet.findMany({ select: { role: true, permissions: true } });
  } catch (e) {
    // Table not created yet (migration pending): the code defaults stay in force.
    if ((e as { code?: string }).code !== "P2021") throw e;
  }
  applyRolePermissions(Object.fromEntries(rows.map((r) => [r.role, r.permissions])));
}

/** Only a Super Admin manages permissions, and the Super Admin role itself is never editable. */
function assertCanManage(actor: Actor | null): asserts actor is Actor {
  if (!actor) throw new UnauthenticatedError();
  if (actor.role !== "SUPER_ADMIN") throw new ForbiddenError("permissions.manage");
}

const UpdateSchema = z.object({
  role: z.enum(EDITABLE_ROLES),
  permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length),
});

export async function updateRolePermissions(actor: Actor | null, raw: z.input<typeof UpdateSchema>) {
  assertCanManage(actor);
  const input = UpdateSchema.parse(raw);
  if (input.role === actor.role) throw new PermissionsError("You cannot change the permissions of your own role");
  await loadRolePermissions();
  const before = [...rolePermissions(input.role)];
  const after = resolveRolePermissions(input.role, input.permissions);
  await db.$transaction(async (tx) => {
    await tx.rolePermissionSet.upsert({
      where: { role: input.role },
      create: { role: input.role, permissions: after, updatedById: actor.id },
      update: { permissions: after, updatedById: actor.id },
    });
    await audit({ actorId: actor.id, action: "permissions.update", entityType: "Role", entityId: input.role, before, after }, tx);
  });
  await loadRolePermissions();
  return { role: input.role, permissions: after };
}

export async function resetRolePermissions(actor: Actor | null, role: Role) {
  assertCanManage(actor);
  if (!isEditableRole(role)) throw new PermissionsError(`${ROLE_LABELS[role]} permissions are fixed`);
  await loadRolePermissions();
  const before = [...rolePermissions(role)];
  await db.$transaction(async (tx) => {
    await tx.rolePermissionSet.deleteMany({ where: { role } });
    await audit({ actorId: actor.id, action: "permissions.reset", entityType: "Role", entityId: role, before, after: [...ROLE_PERMISSIONS[role]] }, tx);
  });
  await loadRolePermissions();
  return { role, permissions: [...ROLE_PERMISSIONS[role]] };
}

/** Matrix for the settings screen: effective permissions, defaults and what is editable. */
export async function permissionMatrix() {
  const rows = await db.rolePermissionSet.findMany({ select: { role: true, updatedAt: true } }).catch(() => []);
  const roles = Object.keys(ROLE_LABELS) as Role[];
  return roles.map((role) => ({
    role,
    label: ROLE_LABELS[role],
    editable: isEditableRole(role),
    permissions: [...rolePermissions(role)],
    defaults: [...ROLE_PERMISSIONS[role]],
    customized: rows.find((r) => r.role === role)?.updatedAt ?? null,
  }));
}

export { LOCKED_PERMISSIONS };
