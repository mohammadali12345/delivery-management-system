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

export type Account = { actor: Actor; sessionId: string; mustChangePassword: boolean };

/**
 * The signed-in account, even while it still has a temporary password. Only for sign-in,
 * sign-out and the change-password page; everything else uses getActor.
 */
export const getAccount = cache(async (): Promise<Account | null> => {
  const token = await readSessionCookie();
  if (!token) return null;
  const session = await validateSessionToken(token);
  if (!session) return null;
  // Apply the Super Admin's role permissions before any check in this request.
  const { loadRolePermissions } = await import("@/server/modules/settings/permissions");
  await loadRolePermissions();
  const u = session.user;
  return {
    actor: { id: u.id, name: u.name, email: u.email, role: u.role, merchantId: u.merchantId, merchantName: u.merchant?.name ?? null },
    sessionId: session.id,
    mustChangePassword: u.mustChangePassword,
  };
});

/**
 * Current actor for this request. Null until a temporary password is replaced, so pages,
 * server actions and downloads are all closed by the same check.
 */
export async function getActor(): Promise<Actor | null> {
  const account = await getAccount();
  return account && !account.mustChangePassword ? account.actor : null;
}

export const CHANGE_PASSWORD_PATH = "/account/password";

export async function requireAccount(): Promise<Account> {
  const account = await getAccount();
  if (!account) redirect("/login");
  return account;
}

export async function requireActor(): Promise<Actor> {
  const account = await requireAccount();
  if (account.mustChangePassword) redirect(CHANGE_PASSWORD_PATH);
  return account.actor;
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
