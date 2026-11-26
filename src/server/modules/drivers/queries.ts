import "server-only";
import { hasPermission } from "@/domain/permissions";
import type { Actor } from "@/server/auth/guard";
import { addDays } from "@/lib/utils";
import { db } from "@/server/db";

/**
 * Drivers with load and recent performance. The cash each driver holds (COD collected, not yet
 * settled) is money: it is only queried and returned for finance roles (accounting.view);
 * everyone else gets `codHeld: null`. USER_ROLES.md: driver settlement is finance-only.
 */
export async function listDrivers(actor: Pick<Actor, "role">) {
  const withCash = hasPermission(actor.role, "accounting.view");
  const since = addDays(new Date(), -30);
  const drivers = await db.user.findMany({
    where: { role: "DRIVER" },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: { id: true, name: true, phone: true, email: true, isActive: true, driverProfile: { include: { homeZone: { select: { name: true } } } } },
  });
  const ids = drivers.map((d) => d.id);
  const [active, outcomes, cod] = await Promise.all([
    db.order.groupBy({ by: ["custodyHolderId"], where: { custodyHolderId: { in: ids }, custody: "WITH_DRIVER" }, _count: true }),
    db.order.groupBy({ by: ["driverId", "status"], where: { driverId: { in: ids }, status: { in: ["DELIVERED", "CANCELLED"] }, OR: [{ deliveredAt: { gte: since } }, { cancelledAt: { gte: since } }] }, _count: true }),
    withCash ? db.order.groupBy({ by: ["driverId", "currency"], where: { driverId: { in: ids }, codStatus: "HELD_BY_DRIVER" }, _sum: { codCollected: true } }) : Promise.resolve([]),
  ]);
  return drivers.map((d) => {
    const delivered = outcomes.find((o) => o.driverId === d.id && o.status === "DELIVERED")?._count ?? 0;
    const cancelled = outcomes.find((o) => o.driverId === d.id && o.status === "CANCELLED")?._count ?? 0;
    return {
      ...d,
      activeLoad: active.find((a) => a.custodyHolderId === d.id)?._count ?? 0,
      delivered30: delivered,
      cancelled30: cancelled,
      rate: delivered + cancelled ? delivered / (delivered + cancelled) : null,
      codHeld: withCash ? cod.filter((c) => c.driverId === d.id).map((c) => ({ currency: c.currency, amount: c._sum.codCollected?.toFixed(2) ?? "0" })) : null,
    };
  });
}
export type DriverRow = Awaited<ReturnType<typeof listDrivers>>[number];
