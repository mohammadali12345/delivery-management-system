// Report definitions shared by /reports (table) and /reports/export (CSV). Every
// report reads real records only. Money is kept per currency, as exact decimal
// strings plus a currency column — USD and LBP are never added together.
import "server-only";
import type { Currency } from "@/generated/prisma/enums";
import { Money } from "@/domain/money";
import { hasPermission, type Permission } from "@/domain/permissions";
import type { Actor } from "@/server/auth/guard";
import { db } from "@/server/db";
import { merchantStatement } from "@/server/modules/finance/statements";
import { ORDER_STATUS_LABEL } from "@/lib/labels";
import { addDays, formatDate, formatDateTime, parseBusinessDate, startOfBusinessDay } from "@/lib/utils";

export type ReportFilters = { from?: string; to?: string; merchantId?: string; driverId?: string; currency?: Currency; status?: string };
export type Cell = string | number | null;
export type ReportColumn = { key: string; label: string; align?: "end"; money?: true };
export type ReportResult = { columns: ReportColumn[]; rows: Record<string, Cell>[]; note?: string; truncated?: boolean };

export type ReportDef = {
  key: string;
  title: string;
  description: string;
  permission: Permission;
  filters: ("range" | "merchant" | "driver" | "currency" | "status")[];
  /** Required filters (the report cannot run without them). */
  requires?: ("merchant" | "currency")[];
  run(f: ReportFilters, limit: number): Promise<ReportResult>;
};

const MAX = 20_000;

/** Period from the filters; defaults to the last 30 Beirut days. */
function period(f: ReportFilters) {
  const from = parseBusinessDate(f.from) ?? addDays(startOfBusinessDay(), -29);
  const toDay = parseBusinessDate(f.to);
  const to = toDay ? addDays(toDay, 1) : addDays(startOfBusinessDay(), 1);
  return { gte: from, lt: to };
}

const ratio = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "—");

export const REPORTS: ReportDef[] = [
  {
    key: "orders",
    title: "Orders by date and merchant",
    description: "Every order registered in the period, with its current state.",
    permission: "reports.view",
    filters: ["range", "merchant", "status"],
    async run(f, limit) {
      const where = { createdAt: period(f), ...(f.merchantId ? { merchantId: f.merchantId } : {}), ...(f.status ? { status: f.status as never } : {}) };
      const rows = await db.order.findMany({
        where, orderBy: { createdAt: "asc" }, take: limit + 1,
        select: { trackingCode: true, barcode: true, createdAt: true, customerName: true, codAmount: true, codCollected: true, deliveryFee: true, currency: true, status: true, deliveredAt: true, merchant: { select: { name: true } }, zone: { select: { name: true } }, driver: { select: { name: true } } },
      });
      return {
        truncated: rows.length > limit,
        columns: [
          { key: "date", label: "Registered" }, { key: "tracking", label: "Order" }, { key: "barcode", label: "Barcode" }, { key: "merchant", label: "Merchant" },
          { key: "recipient", label: "Recipient" }, { key: "area", label: "Area" }, { key: "status", label: "Status" }, { key: "driver", label: "Driver" },
          { key: "currency", label: "Currency" }, { key: "cod", label: "COD", align: "end", money: true }, { key: "collected", label: "Collected", align: "end", money: true },
          { key: "fee", label: "Fee", align: "end", money: true }, { key: "delivered", label: "Delivered" },
        ],
        rows: rows.slice(0, limit).map((o) => ({
          date: formatDate(o.createdAt), tracking: o.trackingCode, barcode: o.barcode, merchant: o.merchant.name, recipient: o.customerName, area: o.zone.name,
          status: ORDER_STATUS_LABEL[o.status], driver: o.driver?.name ?? null, currency: o.currency, cod: o.codAmount.toFixed(2),
          collected: o.codCollected?.toFixed(2) ?? null, fee: o.deliveryFee.toFixed(2), delivered: o.deliveredAt ? formatDateTime(o.deliveredAt) : null,
        })),
      };
    },
  },
  {
    key: "delivery",
    title: "Delivery performance",
    description: "Per day: orders registered, delivered, failed attempts, postponements and cancellations (Beirut days).",
    permission: "reports.view",
    filters: ["range", "merchant"],
    async run(f) {
      const p = period(f);
      const m = f.merchantId ?? null;
      const rows = await db.$queryRaw<{ day: Date; created: bigint; delivered: bigint; failed: bigint; postponed: bigint; cancelled: bigint }[]>`
        WITH days AS (
          SELECT generate_series(date_trunc('day', ${p.gte}::timestamptz AT TIME ZONE 'Asia/Beirut'),
                                 date_trunc('day', (${p.lt}::timestamptz - interval '1 second') AT TIME ZONE 'Asia/Beirut'), interval '1 day') AS day
        )
        SELECT d.day,
          (SELECT count(*) FROM orders o WHERE date_trunc('day', o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Beirut') = d.day AND (${m}::text IS NULL OR o."merchantId" = ${m})) AS created,
          (SELECT count(*) FROM orders o WHERE o.status = 'DELIVERED' AND date_trunc('day', o."deliveredAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Beirut') = d.day AND (${m}::text IS NULL OR o."merchantId" = ${m})) AS delivered,
          (SELECT count(*) FROM delivery_attempts a JOIN orders o ON o.id = a."orderId" WHERE a.outcome = 'FAILED' AND date_trunc('day', a."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Beirut') = d.day AND (${m}::text IS NULL OR o."merchantId" = ${m})) AS failed,
          (SELECT count(*) FROM delivery_attempts a JOIN orders o ON o.id = a."orderId" WHERE a.outcome = 'POSTPONED' AND date_trunc('day', a."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Beirut') = d.day AND (${m}::text IS NULL OR o."merchantId" = ${m})) AS postponed,
          (SELECT count(*) FROM orders o WHERE o.status = 'CANCELLED' AND date_trunc('day', o."cancelledAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Beirut') = d.day AND (${m}::text IS NULL OR o."merchantId" = ${m})) AS cancelled
        FROM days d ORDER BY d.day`;
      const n = (v: bigint) => Number(v);
      const total = rows.reduce((a, r) => ({ c: a.c + n(r.created), d: a.d + n(r.delivered), f: a.f + n(r.failed), p: a.p + n(r.postponed), x: a.x + n(r.cancelled) }), { c: 0, d: 0, f: 0, p: 0, x: 0 });
      return {
        columns: [
          { key: "day", label: "Day" }, { key: "created", label: "Registered", align: "end" }, { key: "delivered", label: "Delivered", align: "end" }, { key: "failed", label: "Failed attempts", align: "end" },
          { key: "postponed", label: "Postponed", align: "end" }, { key: "cancelled", label: "Cancelled", align: "end" }, { key: "success", label: "Success", align: "end" },
        ],
        rows: [
          ...rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), created: n(r.created), delivered: n(r.delivered), failed: n(r.failed), postponed: n(r.postponed), cancelled: n(r.cancelled), success: ratio(n(r.delivered), n(r.delivered) + n(r.cancelled)) })),
          { day: "Total", created: total.c, delivered: total.d, failed: total.f, postponed: total.p, cancelled: total.x, success: ratio(total.d, total.d + total.x) },
        ],
        note: "Success = delivered ÷ (delivered + cancelled). Failed attempts and postponements count driver actions, so one order can count several times.",
      };
    },
  },
  {
    key: "drivers",
    title: "Driver performance",
    description: "Per driver in the period: packages loaded, delivered, failed attempts, cancelled, cash collected and differences.",
    permission: "reports.view",
    filters: ["range", "driver"],
    async run(f) {
      const p = period(f);
      const drivers = await db.user.findMany({ where: { role: "DRIVER", ...(f.driverId ? { id: f.driverId } : {}) }, orderBy: { name: "asc" }, select: { id: true, name: true } });
      const ids = drivers.map((d) => d.id);
      const [loaded, delivered, attempts, cancelled, cash, diffs] = await Promise.all([
        db.custodyEvent.groupBy({ by: ["toHolderId"], where: { toCustody: "WITH_DRIVER", toHolderId: { in: ids }, createdAt: p }, _count: true }),
        db.order.groupBy({ by: ["driverId"], where: { driverId: { in: ids }, status: "DELIVERED", deliveredAt: p }, _count: true }),
        db.deliveryAttempt.groupBy({ by: ["driverId"], where: { driverId: { in: ids }, outcome: "FAILED", createdAt: p }, _count: true }),
        db.order.groupBy({ by: ["driverId"], where: { driverId: { in: ids }, status: "CANCELLED", cancelledAt: p }, _count: true }),
        db.order.groupBy({ by: ["driverId", "currency"], where: { driverId: { in: ids }, status: "DELIVERED", deliveredAt: p }, _sum: { codCollected: true } }),
        db.order.groupBy({ by: ["driverId"], where: { driverId: { in: ids }, codDiscrepancy: true, deliveredAt: p }, _count: true }),
      ]);
      const byId = <T extends { _count: number }>(rows: T[], id: (r: T) => string | null) => new Map(rows.map((r) => [id(r), r._count]));
      const loadedBy = byId(loaded, (r) => r.toHolderId);
      const deliveredBy = byId(delivered, (r) => r.driverId);
      const failedBy = byId(attempts, (r) => r.driverId);
      const cancelledBy = byId(cancelled, (r) => r.driverId);
      const diffsBy = byId(diffs, (r) => r.driverId);
      return {
        columns: [
          { key: "driver", label: "Driver" }, { key: "loaded", label: "Loaded", align: "end" }, { key: "delivered", label: "Delivered", align: "end" }, { key: "failed", label: "Failed attempts", align: "end" },
          { key: "cancelled", label: "Cancelled", align: "end" }, { key: "success", label: "Success", align: "end" }, { key: "usd", label: "Cash USD", align: "end" }, { key: "lbp", label: "Cash LBP", align: "end" }, { key: "diffs", label: "COD differences", align: "end" },
        ],
        rows: drivers.map((d) => {
          const dl = deliveredBy.get(d.id) ?? 0;
          const cx = cancelledBy.get(d.id) ?? 0;
          const sum = (cur: Currency) => cash.find((r) => r.driverId === d.id && r.currency === cur)?._sum.codCollected?.toFixed(cur === "LBP" ? 0 : 2) ?? "0";
          return {
            driver: d.name, loaded: loadedBy.get(d.id) ?? 0, delivered: dl, failed: failedBy.get(d.id) ?? 0, cancelled: cx,
            success: ratio(dl, dl + cx), usd: sum("USD"), lbp: sum("LBP"), diffs: diffsBy.get(d.id) ?? 0,
          };
        }),
        note: "Cash = amounts the drivers recorded as collected on delivery.",
      };
    },
  },
  {
    key: "inventory",
    title: "Warehouse inventory",
    description: "Packages physically in the warehouse now (from custody records), with age and dispatch run.",
    permission: "reports.view",
    filters: ["merchant"],
    async run(f, limit) {
      const rows = await db.order.findMany({
        where: { custody: "AT_WAREHOUSE", ...(f.merchantId ? { merchantId: f.merchantId } : {}) },
        orderBy: { receivedAt: "asc" }, take: limit + 1,
        select: { trackingCode: true, customerName: true, status: true, returnStage: true, receivedAt: true, updatedAt: true, codAmount: true, currency: true, merchant: { select: { name: true } }, zone: { select: { name: true } }, assignedBatch: { select: { code: true } } },
      });
      const now = Date.now();
      return {
        truncated: rows.length > limit,
        columns: [
          { key: "tracking", label: "Order" }, { key: "merchant", label: "Merchant" }, { key: "recipient", label: "Recipient" }, { key: "area", label: "Area" }, { key: "state", label: "State" },
          { key: "since", label: "In warehouse since" }, { key: "age", label: "Days", align: "end" }, { key: "run", label: "Dispatch run" }, { key: "currency", label: "Currency" }, { key: "cod", label: "COD", align: "end", money: true },
        ],
        rows: rows.slice(0, limit).map((o) => {
          const since = o.receivedAt ?? o.updatedAt;
          return {
            tracking: o.trackingCode, merchant: o.merchant.name, recipient: o.customerName, area: o.zone.name,
            state: o.status === "CANCELLED" ? "Return — to hand back" : ORDER_STATUS_LABEL[o.status], since: formatDateTime(since),
            age: Math.floor((now - since.getTime()) / 86_400_000), run: o.assignedBatch?.code ?? null, currency: o.currency, cod: o.codAmount.toFixed(2),
          };
        }),
      };
    },
  },
  {
    key: "missing",
    title: "Missing and lost packages",
    description: "Packages whose custody was broken at a handover (still missing, or declared lost), with the last person responsible.",
    permission: "reports.view",
    filters: ["merchant"],
    async run(f, limit) {
      const rows = await db.order.findMany({
        where: { custody: { in: ["MISSING", "LOST"] }, ...(f.merchantId ? { merchantId: f.merchantId } : {}) },
        orderBy: { updatedAt: "asc" }, take: limit + 1,
        select: {
          id: true, trackingCode: true, customerName: true, status: true, custody: true, codAmount: true, currency: true, merchant: { select: { name: true } }, custodyHolder: { select: { name: true, role: true } },
          custodyEvents: { where: { toCustody: { in: ["MISSING", "LOST"] } }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, reason: true } },
        },
      });
      return {
        truncated: rows.length > limit,
        columns: [
          { key: "tracking", label: "Order" }, { key: "merchant", label: "Merchant" }, { key: "recipient", label: "Recipient" }, { key: "status", label: "Status" }, { key: "state", label: "Missing / lost" },
          { key: "since", label: "Since" }, { key: "holder", label: "Last responsible" }, { key: "reason", label: "Recorded reason" }, { key: "currency", label: "Currency" }, { key: "cod", label: "COD", align: "end", money: true },
        ],
        rows: rows.slice(0, limit).map((o) => ({
          tracking: o.trackingCode, merchant: o.merchant.name, recipient: o.customerName, status: ORDER_STATUS_LABEL[o.status], state: o.custody === "LOST" ? "Lost" : "Missing",
          since: o.custodyEvents[0] ? formatDateTime(o.custodyEvents[0].createdAt) : null, holder: o.custodyHolder?.name ?? null, reason: o.custodyEvents[0]?.reason ?? null,
          currency: o.currency, cod: o.codAmount.toFixed(2),
        })),
      };
    },
  },
  {
    key: "returns",
    title: "Returns",
    description: "Orders cancelled in the period and where each return stands.",
    permission: "reports.view",
    filters: ["range", "merchant"],
    async run(f, limit) {
      const rows = await db.order.findMany({
        where: { status: "CANCELLED", cancelledAt: period(f), ...(f.merchantId ? { merchantId: f.merchantId } : {}) },
        orderBy: { cancelledAt: "asc" }, take: limit + 1,
        select: { trackingCode: true, customerName: true, cancelReason: true, cancelledAt: true, returnedAt: true, returnStage: true, custody: true, merchantFinStatus: true, codAmount: true, currency: true, merchant: { select: { name: true } }, driver: { select: { name: true } } },
      });
      return {
        truncated: rows.length > limit,
        columns: [
          { key: "cancelled", label: "Cancelled" }, { key: "tracking", label: "Order" }, { key: "merchant", label: "Merchant" }, { key: "recipient", label: "Recipient" }, { key: "reason", label: "Reason" },
          { key: "stage", label: "Return stage" }, { key: "custody", label: "Where" }, { key: "returned", label: "Returned to merchant" }, { key: "finance", label: "Merchant finance" }, { key: "currency", label: "Currency" }, { key: "cod", label: "COD", align: "end", money: true },
        ],
        rows: rows.slice(0, limit).map((o) => ({
          cancelled: o.cancelledAt ? formatDateTime(o.cancelledAt) : null, tracking: o.trackingCode, merchant: o.merchant.name, recipient: o.customerName, reason: o.cancelReason,
          stage: o.returnStage.toLowerCase().replaceAll("_", " "), custody: o.custody.toLowerCase().replaceAll("_", " "), returned: o.returnedAt ? formatDateTime(o.returnedAt) : null,
          finance: o.merchantFinStatus.toLowerCase().replaceAll("_", " "), currency: o.currency, cod: o.codAmount.toFixed(2),
        })),
      };
    },
  },
  {
    key: "statement",
    title: "Merchant statement",
    description: "Ledger statement of one merchant in one currency for the period: opening balance, every entry, closing balance.",
    permission: "accounting.view",
    filters: ["range", "merchant", "currency"],
    requires: ["merchant", "currency"],
    async run(f) {
      const p = period(f);
      const st = await merchantStatement(f.merchantId!, f.currency!, p.gte, new Date(p.lt.getTime() - 1));
      const fmt = (m: Money) => m.toStorage();
      return {
        columns: [{ key: "date", label: "Date" }, { key: "type", label: "Entry" }, { key: "memo", label: "Description" }, { key: "order", label: "Order" }, { key: "debit", label: "Charged / paid", align: "end" }, { key: "credit", label: "Credited", align: "end" }, { key: "balance", label: "Balance (owed to merchant)", align: "end" }],
        rows: [
          { date: null, type: "Opening balance", memo: null, order: null, debit: null, credit: null, balance: fmt(st.opening) },
          ...st.lines.map((l) => ({ date: formatDateTime(l.at), type: l.type, memo: l.memo, order: l.orderTracking, debit: l.debit.isZero() ? null : fmt(l.debit), credit: l.credit.isZero() ? null : fmt(l.credit), balance: fmt(l.balance) })),
          { date: null, type: "Closing balance", memo: null, order: null, debit: null, credit: null, balance: fmt(st.closing) },
        ],
        note: st.lines.length ? `Amounts in ${f.currency}.` : `Nothing posted for this merchant in ${f.currency} in this period.`,
      };
    },
  },
  {
    key: "settlements",
    title: "Driver settlements",
    description: "Settlements prepared or confirmed in the period, with expected cash, cash received and differences.",
    permission: "accounting.view",
    filters: ["range", "driver"],
    async run(f, limit) {
      const rows = await db.driverSettlement.findMany({
        where: { createdAt: period(f), ...(f.driverId ? { driverId: f.driverId } : {}) },
        orderBy: { createdAt: "asc" }, take: limit + 1,
        include: { driver: { select: { name: true } }, confirmedBy: { select: { name: true } }, _count: { select: { items: { where: { active: true } } } } },
      });
      return {
        truncated: rows.length > limit,
        columns: [
          { key: "code", label: "Settlement" }, { key: "driver", label: "Driver" }, { key: "status", label: "Status" }, { key: "deliveries", label: "Deliveries", align: "end" }, { key: "currency", label: "Currency" },
          { key: "expected", label: "Expected", align: "end", money: true }, { key: "received", label: "Received", align: "end", money: true }, { key: "difference", label: "Difference", align: "end", money: true },
          { key: "confirmed", label: "Confirmed" }, { key: "note", label: "Note" },
        ],
        rows: rows.slice(0, limit).map((s) => ({
          code: s.code, driver: s.driver.name, status: s.status.toLowerCase(), deliveries: s._count.items, currency: s.currency, expected: s.expectedAmount.toFixed(2),
          received: s.receivedAmount?.toFixed(2) ?? null, difference: s.difference?.toFixed(2) ?? null, confirmed: s.confirmedAt ? `${formatDateTime(s.confirmedAt)} · ${s.confirmedBy?.name}` : null, note: s.note,
        })),
      };
    },
  },
];

export function reportsFor(actor: Actor) {
  return REPORTS.filter((r) => hasPermission(actor.role, r.permission));
}

export { MAX as REPORT_EXPORT_LIMIT };
