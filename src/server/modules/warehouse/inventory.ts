// Warehouse inventory is derived from PHYSICAL CUSTODY (orders.custody, which only
// changes through recorded custody events), never from lifecycle status alone.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { startOfBusinessDay } from "@/lib/utils";

export const IN_WAREHOUSE: Prisma.OrderWhereInput = { custody: "AT_WAREHOUSE" };
/** In the warehouse and dispatchable (not a held return). */
export const AWAITING_DISPATCH: Prisma.OrderWhereInput = { custody: "AT_WAREHOUSE", status: { in: ["IN_WAREHOUSE", "ATTEMPTED", "POSTPONED"] } };
export const RETURNS_HELD: Prisma.OrderWhereInput = { custody: "AT_WAREHOUSE", status: "CANCELLED" };
export const MISSING: Prisma.OrderWhereInput = { custody: "MISSING" };
export const LOST: Prisma.OrderWhereInput = { custody: "LOST" };

export async function inventorySummary(now = new Date()) {
  const today = startOfBusinessDay(now);
  const [inWarehouse, awaiting, returnsHeld, missing, lost, inbound, receivedToday] = await Promise.all([
    db.order.count({ where: IN_WAREHOUSE }),
    db.order.count({ where: AWAITING_DISPATCH }),
    db.order.count({ where: RETURNS_HELD }),
    db.order.count({ where: MISSING }),
    db.order.count({ where: LOST }),
    db.order.count({ where: { custody: "WITH_PICKUP_AGENT" } }),
    // From custody records: every movement into the warehouse today.
    db.custodyEvent.count({ where: { toCustody: "AT_WAREHOUSE", createdAt: { gte: today } } }),
  ]);
  return { inWarehouse, awaiting, returnsHeld, missing, lost, inbound, receivedToday };
}

export async function inventoryByMerchant() {
  const rows = await db.order.groupBy({ by: ["merchantId", "status"], where: IN_WAREHOUSE, _count: true });
  const merchants = await db.merchant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.merchantId))] } }, select: { id: true, name: true, code: true } });
  return merchants
    .map((m) => {
      const mine = rows.filter((r) => r.merchantId === m.id);
      const returns = mine.filter((r) => r.status === "CANCELLED").reduce((a, r) => a + r._count, 0);
      const total = mine.reduce((a, r) => a + r._count, 0);
      return { ...m, total, returns, dispatchable: total - returns };
    })
    .sort((a, b) => b.total - a.total);
}

/** Receiving history from custody records: every movement into the warehouse. */
export async function receivingHistory(f: { from?: Date; to?: Date; merchantId?: string; q?: string; page: number; pageSize: number }) {
  const term = f.q?.trim();
  const where: Prisma.CustodyEventWhereInput = {
    toCustody: "AT_WAREHOUSE",
    ...(f.from || f.to ? { createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lt: f.to } : {}) } } : {}),
    order: {
      ...(f.merchantId ? { merchantId: f.merchantId } : {}),
      ...(term ? { OR: [{ barcode: { contains: term, mode: "insensitive" } }, { trackingCode: { contains: term, mode: "insensitive" } }] } : {}),
    },
  };
  const [rows, total] = await Promise.all([
    db.custodyEvent.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
      include: {
        actor: { select: { name: true } },
        fromHolder: { select: { name: true } },
        batch: { select: { id: true, code: true } },
        order: { select: { id: true, trackingCode: true, barcode: true, customerName: true, custody: true, merchant: { select: { name: true } } } },
      },
    }),
    db.custodyEvent.count({ where }),
  ]);
  return { rows, total };
}
