// Authorization entry points. Pages use requirePermission (redirects); server
// actions and services use authorize (throws). The backend is the security boundary.
import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { Role } from "@/generated/prisma/enums";
import { hasPermission, homeFor, type Permission } from "@/domain/permissions";
import { readSessionCookie, validateSessionToken } from "./session";

export type Actor = {
  id: string;
  name: string;
  email: string;
  role: Role;
  merchantId: string | null;
  merchantName: string | null;
};

export class ForbiddenError extends Error {
  constructor(readonly permission?: string) {
    super(permission ? `Missing permission: ${permission}` : "Forbidden");
    this.name = "ForbiddenError";
  }
}
export class UnauthenticatedError extends Error {
  constructor() {
    super("Not signed in");
    this.name = "UnauthenticatedError";
  }
}

/** Current actor for this request (memoised per request). */
export const getActor = cache(async (): Promise<Actor | null> => {
  const token = await readSessionCookie();
  if (!token) return null;
  const session = await validateSessionToken(token);
  if (!session) return null;
  // Apply the Super Admin's role permissions before any check in this request.
  const { loadRolePermissions } = await import("@/server/modules/settings/permissions");
  await loadRolePermissions();
  const u = session.user;
  return { id: u.id, name: u.name, email: u.email, role: u.role, merchantId: u.merchantId, merchantName: u.merchant?.name ?? null };
});

export async function requireActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login");
  return actor;
}

export async function requirePermission(permission: Permission): Promise<Actor> {
  const actor = await requireActor();
  if (!hasPermission(actor.role, permission)) redirect(`/unauthorized?need=${encodeURIComponent(permission)}`);
  return actor;
}

/** For pages that accept any of several permissions. */
export async function requireAnyPermission(permissions: Permission[]): Promise<Actor> {
  const actor = await requireActor();
  if (!permissions.some((p) => hasPermission(actor.role, p))) redirect("/unauthorized");
  return actor;
}

/** Throwing variant for services / server actions. */
export function authorize(actor: Actor | null, permission: Permission): asserts actor is Actor {
  if (!actor) throw new UnauthenticatedError();
  if (!hasPermission(actor.role, permission)) throw new ForbiddenError(permission);
}

export async function redirectHome(actor: Actor): Promise<never> {
  redirect(homeFor(actor.role));
}
