// Row-level visibility for orders. Every order query goes through this, so a
// merchant can never see another merchant's orders and a driver only sees theirs.
import type { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/domain/permissions";
import { ForbiddenError, type Actor } from "@/server/auth/guard";

export function orderScope(actor: Actor): Prisma.OrderWhereInput {
  if (hasPermission(actor.role, "orders.view.all")) return {};
  if (hasPermission(actor.role, "orders.view.own_merchant")) {
    if (!actor.merchantId) throw new ForbiddenError("orders.view.own_merchant");
    return { merchantId: actor.merchantId };
  }
  if (hasPermission(actor.role, "orders.view.assigned")) {
    if (actor.role === "DRIVER") return { driverId: actor.id };
    if (actor.role === "PICKUP") return { pickupAgentId: actor.id };
  }
  throw new ForbiddenError("orders.view");
}
