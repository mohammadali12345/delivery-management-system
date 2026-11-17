import "server-only";
import type { Currency, OrderStatus } from "@/generated/prisma/enums";
import { sumByCurrency, toDecimal } from "@/domain/money";
import { merchantBalances } from "@/server/modules/finance/statements";
import { addDays, startOfBusinessDay } from "@/lib/utils";
import { db } from "@/server/db";

export type RangeKey = "today" | "7d" | "30d" | "90d";
export function rangeStart(range: RangeKey, now = new Date()) {
  const today = startOfBusinessDay(now);
  return range === "today" ? today : addDays(today, -({ "7d": 6, "30d": 29, "90d": 89 }[range]));
}
export const parseRange = (v: string | undefined): RangeKey => (v === "today" || v === "7d" || v === "90d" ? v : "30d");

type MoneyTotal = { currency: Currency; amount: string; count: number };

export async function dashboardData(range: RangeKey) {
  const now = new Date();
  const today = startOfBusinessDay(now);
  const from = rangeStart(range, now);

  const [byStatus, deliveredToday, cancelledToday, createdInRange, pendingReturns, eligible, codHeld, missing, staleWarehouse, heldReturns, assignedNotLoaded, failedToday, cancelRequests, discrepancies, repeatedFailures, owed, physical] =
    await Promise.all([
      db.order.groupBy({ by: ["status"], _count: true }),
      db.order.count({ where: { status: "DELIVERED", deliveredAt: { gte: today } } }),
      db.order.count({ where: { status: "CANCELLED", cancelledAt: { gte: today } } }),
      db.order.count({ where: { createdAt: { gte: from } } }),
      db.order.count({ where: { status: "CANCELLED", returnStage: { notIn: ["RETURNED_TO_MERCHANT", "CLOSED"] } } }),
      db.order.groupBy({ by: ["currency"], where: { merchantFinStatus: "ELIGIBLE", status: { not: "CANCELLED" } }, _sum: { codAmount: true, deliveryFee: true }, _count: true }),
      db.order.groupBy({ by: ["currency"], where: { codStatus: "HELD_BY_DRIVER" }, _sum: { codCollected: true }, _count: true }),
      db.order.count({ where: { custody: "MISSING" } }),
      db.order.count({ where: { custody: "AT_WAREHOUSE", status: "IN_WAREHOUSE", receivedAt: { lt: addDays(now, -3) } } }),
      db.order.count({ where: { status: "CANCELLED", custody: "WITH_DRIVER", cancelledAt: { lt: addDays(now, -1) } } }),
      db.order.count({ where: { custody: "AT_WAREHOUSE", assignedBatchId: { not: null } } }),
      db.deliveryAttempt.count({ where: { outcome: { in: ["FAILED", "POSTPONED"] }, createdAt: { gte: today } } }),
      db.order.count({ where: { cancelRequestedAt: { not: null } } }),
      db.order.count({ where: { codDiscrepancy: true, adjustments: { none: { status: { not: "REJECTED" } } } } }),
      db.order.count({ where: { status: { in: ["ATTEMPTED", "POSTPONED"] }, attemptCount: { gte: 3 } } }),
      merchantBalances(),
      // Physical position (custody), so a missing package is counted once — as missing.
      db.order.groupBy({ by: ["custody", "status"], where: { custody: { in: ["WITH_PICKUP_AGENT", "AT_WAREHOUSE", "WITH_DRIVER"] } }, _count: true }),
    ]);

  const held = (c: string, s: OrderStatus[]) => physical.filter((r) => r.custody === c && s.includes(r.status)).reduce((a, r) => a + r._count, 0);
  const count = (s: OrderStatus[]) => byStatus.filter((r) => s.includes(r.status)).reduce((a, r) => a + r._count, 0);

  const outcomes = await db.order.groupBy({
    by: ["status"],
    where: { OR: [{ deliveredAt: { gte: from } }, { cancelledAt: { gte: from } }] },
    _count: true,
  });
  const delivered = outcomes.find((o) => o.status === "DELIVERED")?._count ?? 0;
  const cancelled = outcomes.find((o) => o.status === "CANCELLED")?._count ?? 0;

  // COD − fee of verified, not-yet-advanced orders: a projection, not an advance calculation.
  const eligibleTotals: MoneyTotal[] = eligible.map((e) => ({
    currency: e.currency,
    amount: toDecimal(e._sum.codAmount?.toString() ?? "0").minus(toDecimal(e._sum.deliveryFee?.toString() ?? "0")).toFixed(2),
    count: e._count,
  }));

  return {
    kpis: {
      total: byStatus.reduce((a, r) => a + r._count, 0),
      createdInRange,
      pendingPickup: count(["REGISTERED"]),
      inTransit: held("WITH_PICKUP_AGENT", ["PICKED_UP"]),
      inWarehouse: held("AT_WAREHOUSE", ["IN_WAREHOUSE", "ATTEMPTED", "POSTPONED"]),
      outForDelivery: held("WITH_DRIVER", ["OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"]),
      deliveredToday,
      cancelledToday,
      pendingReturns,
      assignedNotLoaded,
      failedToday,
      missing,
      successRate: delivered + cancelled > 0 ? delivered / (delivered + cancelled) : null,
      deliveredInRange: delivered,
      cancelledInRange: cancelled,
    },
    eligibleAdvance: eligibleTotals,
    codHeld: codHeld.map((c) => ({ currency: c.currency, amount: c._sum.codCollected?.toFixed(2) ?? "0", count: c._count })),
    statusDistribution: byStatus.map((r) => ({ status: r.status, count: r._count })),
    owedToMerchants: [...sumByCurrency(owed, (b) => ({ amount: b.owed.amount, currency: b.currency })).values()].map((m) => ({ currency: m.currency, amount: m.toStorage() })),
    attention: { missing, staleWarehouse, heldReturns, pendingValidation: count(["PENDING_VALIDATION"]), cancelRequests, discrepancies, repeatedFailures },
    from,
  };
}

/** Daily created / delivered / cancelled counts in Beirut days. */
export async function dailySeries(from: Date) {
  const rows = await db.$queryRaw<{ day: Date; created: bigint; delivered: bigint; cancelled: bigint }[]>`
    WITH days AS (
      SELECT generate_series(
        date_trunc('day', ${from}::timestamptz AT TIME ZONE 'Asia/Beirut'),
        date_trunc('day', now() AT TIME ZONE 'Asia/Beirut'),
        interval '1 day') AS day
    )
    SELECT d.day,
      (SELECT count(*) FROM orders o WHERE date_trunc('day', o."createdAt" AT TIME ZONE 'Asia/Beirut') = d.day) AS created,
      (SELECT count(*) FROM orders o WHERE o.status = 'DELIVERED' AND date_trunc('day', o."deliveredAt" AT TIME ZONE 'Asia/Beirut') = d.day) AS delivered,
      (SELECT count(*) FROM orders o WHERE o.status = 'CANCELLED' AND date_trunc('day', o."cancelledAt" AT TIME ZONE 'Asia/Beirut') = d.day) AS cancelled
    FROM days d ORDER BY d.day`;
  return rows.map((r) => ({
    day: r.day.toISOString().slice(0, 10),
    created: Number(r.created),
    delivered: Number(r.delivered),
    cancelled: Number(r.cancelled),
  }));
}

export async function driverPerformance(from: Date, limit = 6) {
  const rows = await db.order.groupBy({
    by: ["driverId", "status"],
    where: { driverId: { not: null }, OR: [{ deliveredAt: { gte: from } }, { cancelledAt: { gte: from } }, { status: { in: ["OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"] } }] },
    _count: true,
  });
  const ids = [...new Set(rows.map((r) => r.driverId!))];
  const drivers = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  return drivers
    .map((d) => {
      const mine = rows.filter((r) => r.driverId === d.id);
      const c = (s: string) => mine.find((r) => r.status === s)?._count ?? 0;
      const delivered = c("DELIVERED");
      const cancelled = c("CANCELLED");
      return {
        id: d.id,
        name: d.name,
        delivered,
        cancelled,
        active: c("OUT_FOR_DELIVERY") + c("ATTEMPTED") + c("POSTPONED"),
        rate: delivered + cancelled > 0 ? delivered / (delivered + cancelled) : null,
      };
    })
    .sort((a, b) => b.delivered - a.delivered)
    .slice(0, limit);
}

export async function merchantActivity(from: Date, limit = 6) {
  const rows = await db.order.groupBy({ by: ["merchantId"], where: { createdAt: { gte: from } }, _count: true, orderBy: { _count: { merchantId: "desc" } }, take: limit });
  const merchants = await db.merchant.findMany({ where: { id: { in: rows.map((r) => r.merchantId) } }, select: { id: true, name: true, code: true } });
  return rows.map((r) => ({ ...merchants.find((m) => m.id === r.merchantId)!, orders: r._count }));
}

export async function recentActivity(limit = 8) {
  return db.orderEvent.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { actor: { select: { name: true } }, order: { select: { id: true, trackingCode: true, merchant: { select: { name: true } } } } },
  });
}

export async function recentOrders(limit = 6) {
  return db.order.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, trackingCode: true, customerName: true, codAmount: true, currency: true, status: true, createdAt: true, merchant: { select: { name: true } }, zone: { select: { name: true } } },
  });
}
