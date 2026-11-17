import "server-only";
import { addDays } from "@/lib/utils";
import { db } from "@/server/db";

export async function listDrivers() {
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
    db.order.groupBy({ by: ["driverId", "currency"], where: { driverId: { in: ids }, codStatus: "HELD_BY_DRIVER" }, _sum: { codCollected: true } }),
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
      codHeld: cod.filter((c) => c.driverId === d.id).map((c) => ({ currency: c.currency, amount: c._sum.codCollected?.toFixed(2) ?? "0" })),
    };
  });
}
export type DriverRow = Awaited<ReturnType<typeof listDrivers>>[number];
