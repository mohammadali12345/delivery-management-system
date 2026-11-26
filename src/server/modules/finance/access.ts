import "server-only";
import { hasPermission } from "@/domain/permissions";
import { ForbiddenError, UnauthenticatedError, type Actor } from "@/server/auth/guard";

/**
 * Who may see one merchant's money (ledger balance, statement, eligible COD, advances,
 * payouts). Finance roles hold `accounting.view` (Super Admin, Ops Manager read-only,
 * Accountant); a merchant may see its own account only. Every other role — Data Entry,
 * Pickup, Warehouse, Driver — sees merchant contact and order data, never its finances.
 * Uses existing permissions only (USER_ROLES.md: "Merchant statements").
 */
export function canViewMerchantFinance(actor: Pick<Actor, "role" | "merchantId"> | null, merchantId: string): boolean {
  if (!actor) return false;
  if (hasPermission(actor.role, "accounting.view")) return true;
  return actor.role === "MERCHANT" && actor.merchantId === merchantId;
}

/** Throwing variant for services and server components. */
export function authorizeMerchantFinance(actor: Actor | null, merchantId: string): asserts actor is Actor {
  if (!actor) throw new UnauthenticatedError();
  if (!canViewMerchantFinance(actor, merchantId)) throw new ForbiddenError("accounting.view");
}
