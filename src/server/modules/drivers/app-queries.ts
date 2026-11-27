import "server-only";
import type { Actor } from "@/server/auth/guard";
import { startOfBusinessDay } from "@/lib/utils";
import { db } from "@/server/db";
import { orderScope } from "@/server/modules/orders/scope";

const select = {
  id: true, trackingCode: true, customerName: true, phone: true, address: true, status: true, codAmount: true, currency: true,
  notes: true, postponedUntil: true, cancelRequestedAt: true, attemptCount: true,
  zone: { select: { name: true } }, merchant: { select: { name: true } },
} as const;

/** Driver's own data only — scoped through orderScope (driverId = actor) and custody holder. */
export async function driverToday(actor: Actor) {
  const scope = orderScope(actor);
  const today = startOfBusinessDay();
  const activeWhere = { custody: "WITH_DRIVER" as const, custodyHolderId: actor.id, status: { not: "CANCELLED" as const } };
  const [active, deliveredToday, notDeliveredToday, codHeld, returnsHeld, codExpected] = await Promise.all([
    db.order.findMany({ where: activeWhere, orderBy: [{ status: "asc" }, { dispatchedAt: "asc" }], select }),
    db.order.count({ where: { AND: [scope, { status: "DELIVERED", deliveredAt: { gte: today } }] } }),
    db.deliveryAttempt.count({ where: { driverId: actor.id, outcome: { in: ["FAILED", "POSTPONED"] }, createdAt: { gte: today } } }),
    // Cash = what was actually collected, which may differ from the expected COD.
    db.order.groupBy({ by: ["currency"], where: { AND: [scope, { codStatus: "HELD_BY_DRIVER" }] }, _sum: { codCollected: true }, _count: true }),
    db.order.findMany({ where: { custody: "WITH_DRIVER", custodyHolderId: actor.id, status: "CANCELLED" }, select }),
    // Expected COD = what the packages in hand should bring in. Not cash held: it becomes
    // cash only when a delivery records the amount actually collected.
    db.order.groupBy({ by: ["currency"], where: activeWhere, _sum: { codAmount: true }, _count: true }),
  ]);
  return {
    active,
    deliveredToday,
    failedToday: notDeliveredToday,
    returnsHeld,
    codHeld: codHeld.map((c) => ({ currency: c.currency, amount: c._sum.codCollected?.toFixed(2) ?? "0", count: c._count })),
    codExpected: codExpected.map((c) => ({ currency: c.currency, amount: c._sum.codAmount?.toFixed(2) ?? "0", count: c._count })),
  };
}

export async function driverRecent(actor: Actor, take = 20) {
  return db.order.findMany({ where: { AND: [orderScope(actor), { status: { in: ["DELIVERED", "CANCELLED"] } }] }, orderBy: { updatedAt: "desc" }, take, select });
}

/** Delivered orders whose cash the driver still holds (not yet settled with accounting). */
export async function driverCashOrders(actor: Actor) {
  return db.order.findMany({
    where: { AND: [orderScope(actor), { codStatus: "HELD_BY_DRIVER" }] },
    orderBy: { deliveredAt: "desc" },
    select: { id: true, trackingCode: true, customerName: true, currency: true, codAmount: true, codCollected: true, codDiscrepancy: true, deliveredAt: true },
  });
}
