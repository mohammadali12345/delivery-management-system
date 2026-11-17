import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { Currency, OrderStatus } from "@/generated/prisma/enums";
import { db } from "@/server/db";
import type { Actor } from "@/server/auth/guard";
import { orderScope } from "./scope";

export type OrderListFilters = {
  q?: string;
  status?: string;
  merchantId?: string;
  zoneId?: string;
  currency?: string;
  custody?: string;
  sort?: string;
  page: number;
  pageSize: number;
  extraWhere?: Prisma.OrderWhereInput;
};

const SORTS: Record<string, keyof Prisma.OrderOrderByWithRelationInput> = {
  created: "createdAt",
  cod: "codAmount",
  customer: "customerName",
  tracking: "trackingCode",
  status: "status",
  received: "receivedAt",
};

export function orderSearchWhere(q: string | undefined): Prisma.OrderWhereInput {
  const term = q?.trim();
  if (!term) return {};
  const digits = term.replace(/\D/g, "");
  return {
    OR: [
      { trackingCode: { contains: term, mode: "insensitive" } },
      { barcode: { contains: term, mode: "insensitive" } },
      { externalRef: { contains: term, mode: "insensitive" } },
      { customerName: { contains: term, mode: "insensitive" } },
      ...(digits.length >= 4 ? [{ phone: { contains: digits.replace(/^0/, "") } }] : []),
    ],
  };
}

export async function listOrders(actor: Actor, f: OrderListFilters) {
  const where: Prisma.OrderWhereInput = {
    AND: [
      orderScope(actor),
      orderSearchWhere(f.q),
      f.status ? { status: f.status as OrderStatus } : {},
      f.merchantId ? { merchantId: f.merchantId } : {},
      f.zoneId ? { zoneId: f.zoneId } : {},
      f.currency ? { currency: f.currency as Currency } : {},
      f.custody ? { custody: f.custody as Prisma.OrderWhereInput["custody"] } : {},
      f.extraWhere ?? {},
    ],
  };
  const [field, dir] = (f.sort ?? "created:desc").split(":");
  const orderBy = { [SORTS[field ?? ""] ?? "createdAt"]: dir === "asc" ? "asc" : "desc" } as Prisma.OrderOrderByWithRelationInput;

  const [rows, total] = await Promise.all([
    db.order.findMany({
      where,
      orderBy: [orderBy, { id: "desc" }],
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
      select: {
        id: true, trackingCode: true, barcode: true, customerName: true, phone: true, address: true, city: true,
        codAmount: true, currency: true, deliveryFee: true, status: true, custody: true, returnStage: true,
        merchantFinStatus: true, codStatus: true, createdAt: true, receivedAt: true, isDemo: true,
        attemptCount: true, postponedUntil: true, cancelRequestedAt: true, cancelRequestReason: true, codDiscrepancy: true,
        assignedBatch: { select: { id: true, code: true, assignee: { select: { id: true, name: true } } } },
        merchant: { select: { id: true, name: true, code: true } },
        custodyHolder: { select: { id: true, name: true } },
        zone: { select: { id: true, name: true } },
        driver: { select: { id: true, name: true } },
      },
    }),
    db.order.count({ where }),
  ]);
  return { rows, total };
}
export type OrderRow = Awaited<ReturnType<typeof listOrders>>["rows"][number];

export async function getOrder(actor: Actor, id: string) {
  return db.order.findFirst({
    where: { AND: [orderScope(actor), { id }] },
    include: {
      merchant: { select: { id: true, name: true, code: true, phone: true } },
      zone: true,
      driver: { select: { id: true, name: true, phone: true } },
      pickupAgent: { select: { id: true, name: true } },
      custodyHolder: { select: { id: true, name: true, role: true } },
      createdBy: { select: { name: true } },
      feeRule: { select: { scope: true } },
      cancelRequestedBy: { select: { name: true } },
      assignedBatch: { select: { id: true, code: true, assignee: { select: { name: true } } } },
      attempts: { orderBy: { createdAt: "desc" }, include: { driver: { select: { name: true } }, recordedBy: { select: { name: true } } } },
      events: { orderBy: { createdAt: "desc" }, include: { actor: { select: { name: true } } } },
      batchItems: { include: { batch: { select: { id: true, code: true, type: true, status: true } } }, orderBy: { batch: { openedAt: "asc" } } },
      custodyEvents: {
        orderBy: [{ createdAt: "desc" }, { txId: "desc" }],
        include: {
          actor: { select: { name: true } },
          fromHolder: { select: { name: true } },
          toHolder: { select: { name: true } },
          batch: { select: { id: true, code: true, type: true } },
        },
      },
      scanEvents: {
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { user: { select: { name: true } }, batch: { select: { id: true, code: true, type: true } } },
      },
    },
  });
}

export async function orderAuditTrail(orderId: string) {
  return db.auditLog.findMany({
    where: { entityType: "Order", entityId: orderId },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { actor: { select: { name: true } } },
  });
}

export async function lookupBarcode(actor: Actor, code: string) {
  const term = code.trim();
  return db.order.findMany({
    where: { AND: [orderScope(actor), { OR: [{ barcode: term }, { trackingCode: term.toUpperCase() }] }] },
    take: 5,
    select: {
      id: true, trackingCode: true, barcode: true, customerName: true, status: true, custody: true,
      merchant: { select: { name: true } }, zone: { select: { name: true } },
    },
  });
}

export async function orderFormOptions() {
  const [merchants, zones] = await Promise.all([
    db.merchant.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true, defaultCurrency: true } }),
    db.zone.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, region: true } }),
  ]);
  return { merchants, zones };
}
