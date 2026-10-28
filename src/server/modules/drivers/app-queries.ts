import "server-only";
import type { Actor } from "@/server/auth/guard";
import { startOfBusinessDay } from "@/lib/utils";
import { db } from "@/server/db";
import { orderScope } from "@/server/modules/orders/scope";

const select = {
  id: true, trackingCode: true, customerName: true, phone: true, address: true, status: true, codAmount: true, currency: true,
  notes: true, zone: { select: { name: true } }, merchant: { select: { name: true } },
} as const;

/** Driver's own data only — scoped through orderScope (driverId = actor). */
export async function driverToday(actor: Actor) {
  const scope = orderScope(actor);
  const today = startOfBusinessDay();
  const [active, deliveredToday, failedToday, codHeld, returnsHeld] = await Promise.all([
    db.order.findMany({ where: { AND: [scope, { custody: "WITH_DRIVER", custodyHolderId: actor.id, status: { not: "CANCELLED" } }] }, orderBy: { dispatchedAt: "asc" }, select }),
    db.order.count({ where: { AND: [scope, { status: "DELIVERED", deliveredAt: { gte: today } }] } }),
    db.order.count({ where: { AND: [scope, { status: { in: ["ATTEMPTED", "POSTPONED", "CANCELLED"] }, updatedAt: { gte: today } }] } }),
    db.order.groupBy({ by: ["currency"], where: { AND: [scope, { codStatus: "HELD_BY_DRIVER" }] }, _sum: { codAmount: true }, _count: true }),
    db.order.findMany({ where: { AND: [scope, { status: "CANCELLED", custody: "WITH_DRIVER" }] }, select }),
  ]);
  return {
    active,
    deliveredToday,
    failedToday,
    returnsHeld,
    codHeld: codHeld.map((c) => ({ currency: c.currency, amount: c._sum.codAmount?.toFixed(2) ?? "0", count: c._count })),
  };
}

export async function driverRecent(actor: Actor, take = 20) {
  return db.order.findMany({ where: { AND: [orderScope(actor), { status: { in: ["DELIVERED", "CANCELLED"] } }] }, orderBy: { updatedAt: "desc" }, take, select });
}
