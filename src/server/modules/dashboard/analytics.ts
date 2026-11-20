// Read-only analytics for the v2 dashboard. Every figure is counted from real
// records (orders, delivery attempts, merchant advances); nothing is estimated,
// and money is always kept per currency (USD and LBP are never added together).
import "server-only";
import type { Currency } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import { addDays, startOfBusinessDay } from "@/lib/utils";

export type Range = "7d" | "30d" | "90d";
export type Grain = "day" | "week" | "month";
export const parseV2Range = (v?: string): Range => (v === "7d" || v === "90d" ? v : "30d");
export const parseGrain = (v: string | undefined, range: Range): Grain => (v === "day" || v === "week" || v === "month" ? v : range === "90d" ? "week" : "day");
const DAYS: Record<Range, number> = { "7d": 7, "30d": 30, "90d": 90 };

export function periodBounds(range: Range, now = new Date()) {
  const today = startOfBusinessDay(now);
  const from = addDays(today, -(DAYS[range] - 1));
  const prevFrom = addDays(from, -DAYS[range]);
  return { from, to: now, prevFrom, prevTo: from };
}

const TZ = "Asia/Beirut";

const BUCKETS = `SELECT generate_series(date_trunc($2, $1::timestamptz AT TIME ZONE '${TZ}'), date_trunc($2, now() AT TIME ZONE '${TZ}'), ('1 ' || $2)::interval) AS k`;
const trunc = (col: string) => `date_trunc($2, ${col} AT TIME ZONE '${TZ}')`;

/** Received / delivered / failed attempts / cancelled per bucket (Beirut calendar). One grouped pass per measure. */
export async function volumeSeries(from: Date, grain: Grain) {
  const rows = await db.$queryRawUnsafe<{ bucket: string; received: bigint | null; delivered: bigint | null; failed: bigint | null; cancelled: bigint | null }[]>(
    `WITH b AS (${BUCKETS}),
       r AS (SELECT ${trunc('"createdAt"')} k, count(*) n FROM orders WHERE "createdAt" >= $1 AND status NOT IN ('VOIDED','REJECTED') GROUP BY 1),
       d AS (SELECT ${trunc('"deliveredAt"')} k, count(*) n FROM orders WHERE status = 'DELIVERED' AND "deliveredAt" >= $1 GROUP BY 1),
       f AS (SELECT ${trunc('"createdAt"')} k, count(*) n FROM delivery_attempts WHERE outcome = 'FAILED' AND "createdAt" >= $1 GROUP BY 1),
       c AS (SELECT ${trunc('"cancelledAt"')} k, count(*) n FROM orders WHERE status = 'CANCELLED' AND "cancelledAt" >= $1 GROUP BY 1)
     SELECT to_char(b.k, 'YYYY-MM-DD') AS bucket, r.n AS received, d.n AS delivered, f.n AS failed, c.n AS cancelled
       FROM b LEFT JOIN r ON r.k = b.k LEFT JOIN d ON d.k = b.k LEFT JOIN f ON f.k = b.k LEFT JOIN c ON c.k = b.k
      ORDER BY b.k`,
    from, grain,
  );
  return rows.map((r) => ({ bucket: r.bucket, received: Number(r.received ?? 0), delivered: Number(r.delivered ?? 0), failed: Number(r.failed ?? 0), cancelled: Number(r.cancelled ?? 0) }));
}

/** COD the drivers recorded as collected, per bucket and currency (delivered orders). */
export async function codSeries(from: Date, grain: Grain) {
  const rows = await db.$queryRawUnsafe<{ bucket: string; usd: string | null; lbp: string | null }[]>(
    `WITH b AS (${BUCKETS}),
       s AS (SELECT ${trunc('"deliveredAt"')} k, currency, sum("codCollected") v FROM orders WHERE status = 'DELIVERED' AND "deliveredAt" >= $1 GROUP BY 1, 2)
     SELECT to_char(b.k, 'YYYY-MM-DD') AS bucket,
       (SELECT v::text FROM s WHERE s.k = b.k AND s.currency = 'USD') AS usd,
       (SELECT v::text FROM s WHERE s.k = b.k AND s.currency = 'LBP') AS lbp
       FROM b ORDER BY b.k`,
    from, grain,
  );
  return rows.map((r) => ({ bucket: r.bucket, USD: Number(r.usd ?? 0), LBP: Number(r.lbp ?? 0) }));
}

export const STATUS_GROUPS = [
  { key: "pending", label: "Pending pickup" },
  { key: "transit", label: "In transit" },
  { key: "warehouse", label: "In warehouse" },
  { key: "out", label: "Out for delivery" },
  { key: "delivered", label: "Delivered" },
  { key: "returns", label: "Cancelled / returns" },
  { key: "missing", label: "Missing / lost" },
] as const;
export type StatusGroupKey = (typeof STATUS_GROUPS)[number]["key"];

/** Every live order in exactly one group (voided / rejected excluded). */
export async function statusGroups() {
  const rows = await db.$queryRaw<{ g: string; n: bigint }[]>`
    SELECT CASE
      WHEN custody IN ('MISSING','LOST') THEN 'missing'
      WHEN status = 'DELIVERED' THEN 'delivered'
      WHEN status = 'CANCELLED' THEN 'returns'
      WHEN status IN ('REGISTERED','PENDING_VALIDATION') THEN 'pending'
      WHEN custody = 'WITH_PICKUP_AGENT' THEN 'transit'
      WHEN custody = 'AT_WAREHOUSE' THEN 'warehouse'
      WHEN custody = 'WITH_DRIVER' THEN 'out'
      ELSE 'other' END AS g, count(*) AS n
    FROM orders WHERE status NOT IN ('VOIDED','REJECTED') GROUP BY 1`;
  return STATUS_GROUPS.map((s) => ({ ...s, count: Number(rows.find((r) => r.g === s.key)?.n ?? 0) }));
}

/** Current period vs the previous period of the same length. */
export async function periodComparison(range: Range) {
  const { from, prevFrom, prevTo } = periodBounds(range);
  const span = async (a: Date, b?: Date) => {
    const t = b ? { gte: a, lt: b } : { gte: a };
    const [received, delivered, cancelled, failed] = await Promise.all([
      db.order.count({ where: { createdAt: t, status: { notIn: ["VOIDED", "REJECTED"] } } }),
      db.order.count({ where: { status: "DELIVERED", deliveredAt: t } }),
      db.order.count({ where: { status: "CANCELLED", cancelledAt: t } }),
      db.deliveryAttempt.count({ where: { outcome: "FAILED", createdAt: t } }),
    ]);
    return { received, delivered, cancelled, failed, rate: delivered + cancelled > 0 ? delivered / (delivered + cancelled) : null };
  };
  const [current, previous] = await Promise.all([span(from), span(prevFrom, prevTo)]);
  return { current, previous };
}

/** Per driver: delivered and failed attempts in the period, packages held now, cash held per currency. */
export async function driverBoard(from: Date, limit = 8) {
  const [delivered, failed, holding, cash] = await Promise.all([
    db.order.groupBy({ by: ["driverId"], where: { status: "DELIVERED", deliveredAt: { gte: from }, driverId: { not: null } }, _count: true }),
    db.deliveryAttempt.groupBy({ by: ["driverId"], where: { outcome: "FAILED", createdAt: { gte: from } }, _count: true }),
    db.order.groupBy({ by: ["custodyHolderId"], where: { custody: "WITH_DRIVER" }, _count: true }),
    db.order.groupBy({ by: ["driverId", "currency"], where: { codStatus: "HELD_BY_DRIVER" }, _sum: { codCollected: true } }),
  ]);
  const ids = [...new Set([...delivered.map((d) => d.driverId!), ...failed.map((f) => f.driverId), ...holding.map((h) => h.custodyHolderId!), ...cash.map((c) => c.driverId!)])];
  const users = await db.user.findMany({ where: { id: { in: ids }, role: "DRIVER" }, select: { id: true, name: true } });
  return users
    .map((u) => {
      const d = delivered.find((x) => x.driverId === u.id)?._count ?? 0;
      const f = failed.find((x) => x.driverId === u.id)?._count ?? 0;
      return {
        id: u.id,
        name: u.name,
        delivered: d,
        failed: f,
        holding: holding.find((x) => x.custodyHolderId === u.id)?._count ?? 0,
        cash: cash.filter((c) => c.driverId === u.id).map((c) => ({ currency: c.currency as Currency, amount: c._sum.codCollected?.toFixed(2) ?? "0.00" })),
      };
    })
    .sort((a, b) => b.delivered + b.failed + b.holding - (a.delivered + a.failed + a.holding))
    .slice(0, limit);
}

/** COD recorded as collected in the period, per currency. */
export async function codCollected(from: Date) {
  const rows = await db.order.groupBy({ by: ["currency"], where: { status: "DELIVERED", deliveredAt: { gte: from } }, _sum: { codCollected: true }, _count: true });
  return rows.map((r) => ({ currency: r.currency as Currency, amount: r._sum.codCollected?.toFixed(2) ?? "0.00", count: r._count }));
}

/** Merchant advances by status and currency (drafts are calculations; nothing is paid while posting is off). */
export async function advanceSummary() {
  const rows = await db.merchantAdvance.groupBy({ by: ["status", "currency"], where: { status: { not: "VOIDED" } }, _sum: { netPayable: true, paidAmount: true }, _count: true });
  return rows.map((r) => ({ status: r.status, currency: r.currency as Currency, count: r._count, net: r._sum.netPayable?.toFixed(2) ?? "0.00", paid: r._sum.paidAmount?.toFixed(2) ?? "0.00" }));
}
