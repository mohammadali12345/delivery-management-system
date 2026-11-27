import "server-only";
import type { Actor } from "@/server/auth/guard";
import { startOfBusinessDay } from "@/lib/utils";
import { db } from "@/server/db";
import { orderScope } from "@/server/modules/orders/scope";
import { filterWhere, stageWhere, withStages } from "./assignments";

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

/** Delivered orders whose cash the driver still holds (not yet settled with accounting). */
export async function driverCashOrders(actor: Actor) {
  return db.order.findMany({
    where: { AND: [orderScope(actor), { codStatus: "HELD_BY_DRIVER" }] },
    orderBy: { deliveredAt: "desc" },
    select: { id: true, trackingCode: true, customerName: true, currency: true, codAmount: true, codCollected: true, codDiscrepancy: true, deliveredAt: true },
  });
}

/** Driver app order filters. Each is the driver's own scope AND the shared stage filters. */
export const DRIVER_APP_FILTERS = ["todo", "done", "failed", "all"] as const;
export type DriverAppFilter = (typeof DRIVER_APP_FILTERS)[number];

function appFilterWhere(f: DriverAppFilter, d: string) {
  if (f === "todo") return { OR: [stageWhere("RECEIVED", d), stageWhere("OUT_FOR_DELIVERY", d)] };
  if (f === "done") return stageWhere("DELIVERED", d);
  if (f === "failed") return { OR: [stageWhere("CANCELLED_FAILED", d), stageWhere("RETURNING", d)] };
  return filterWhere("ALL", d);
}

export async function driverOrders(actor: Actor, filter: DriverAppFilter, take = 100) {
  const scope = orderScope(actor);
  const where = (f: DriverAppFilter) => ({ AND: [scope, appFilterWhere(f, actor.id)] });
  const [rows, ...counts] = await Promise.all([
    db.order.findMany({
      where: where(filter),
      orderBy: filter === "todo" ? [{ status: "asc" as const }, { dispatchedAt: "asc" as const }] : [{ updatedAt: "desc" as const }],
      take,
      select,
    }),
    ...DRIVER_APP_FILTERS.map((f) => db.order.count({ where: where(f) })),
  ]);
  // Packages assigned to this driver but not loaded yet are not the driver's orders until the
  // loading scan; only their count is shown (no details), so the scope is unchanged.
  const waitingAtWarehouse = await db.order.count({ where: stageWhere("ASSIGNED", actor.id) });
  return {
    rows: await withStages(rows, actor.id),
    counts: Object.fromEntries(DRIVER_APP_FILTERS.map((f, i) => [f, counts[i]!])) as Record<DriverAppFilter, number>,
    waitingAtWarehouse,
  };
}
