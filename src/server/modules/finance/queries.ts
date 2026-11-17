import "server-only";
import type { AdjustmentStatus, AdvanceStatus, Currency, SettlementStatus } from "@/generated/prisma/enums";
import { Money } from "@/domain/money";
import { db } from "@/server/db";

export async function listAdvances(opts: { status?: AdvanceStatus[]; merchantId?: string; take?: number } = {}) {
  return db.merchantAdvance.findMany({
    where: { ...(opts.status ? { status: { in: opts.status } } : {}), ...(opts.merchantId ? { merchantId: opts.merchantId } : {}) },
    orderBy: { createdAt: "desc" },
    take: opts.take ?? 100,
    include: { merchant: { select: { id: true, name: true } }, createdBy: { select: { name: true } }, _count: { select: { items: { where: { active: true } } } } },
  });
}
export type AdvanceRow = Awaited<ReturnType<typeof listAdvances>>[number];

export async function getAdvance(id: string) {
  return db.merchantAdvance.findUnique({
    where: { id },
    include: {
      merchant: { select: { id: true, name: true, code: true } },
      createdBy: { select: { name: true } },
      approvedBy: { select: { name: true } },
      items: {
        where: { active: true },
        orderBy: { order: { trackingCode: "asc" } },
        include: { order: { select: { id: true, trackingCode: true, customerName: true, status: true, merchantFinStatus: true, receivedAt: true } } },
      },
      payments: { orderBy: { paidAt: "asc" }, include: { paidBy: { select: { name: true } } } },
      allocations: { include: { adjustment: { select: { id: true, code: true, type: true } } } },
    },
  });
}
export type AdvanceFull = NonNullable<Awaited<ReturnType<typeof getAdvance>>>;

/** Approved receivables of a merchant that can still be offset, with what remains. */
export async function offsettableAdjustments(merchantId: string, currency: Currency) {
  const adjs = await db.financialAdjustment.findMany({
    where: { merchantId, currency, status: { in: ["APPROVED", "PARTIALLY_OFFSET"] }, amount: { gt: 0 } },
    include: { allocations: { select: { amount: true } } },
    orderBy: { createdAt: "asc" },
  });
  return adjs.map((a) => {
    const used = Money.sum(a.allocations.map((x) => Money.of(x.amount.toString(), currency)), currency);
    return { id: a.id, code: a.code, type: a.type, reason: a.reason, remaining: Money.of(a.amount.toString(), currency).minus(used) };
  });
}

export async function listAdjustments(opts: { status?: AdjustmentStatus[]; merchantId?: string; take?: number } = {}) {
  return db.financialAdjustment.findMany({
    where: { ...(opts.status ? { status: { in: opts.status } } : {}), ...(opts.merchantId ? { merchantId: opts.merchantId } : {}) },
    orderBy: { createdAt: "desc" },
    take: opts.take ?? 100,
    include: {
      merchant: { select: { id: true, name: true } },
      order: { select: { id: true, trackingCode: true } },
      requestedBy: { select: { id: true, name: true } },
      decidedBy: { select: { name: true } },
    },
  });
}
export type AdjustmentRow = Awaited<ReturnType<typeof listAdjustments>>[number];

/** Orders that may need an adjustment: cancelled after an advance, or delivered with a COD difference. */
export async function adjustmentCandidates() {
  return db.order.findMany({
    where: { OR: [{ merchantFinStatus: "ADJUSTMENT_PENDING" }, { codDiscrepancy: true, adjustments: { none: { status: { not: "REJECTED" } } } }] },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: {
      id: true, trackingCode: true, customerName: true, status: true, merchantFinStatus: true, codDiscrepancy: true, codAmount: true, codCollected: true, deliveryFee: true, currency: true,
      merchant: { select: { id: true, name: true } },
      adjustments: { select: { code: true, status: true } },
    },
  });
}

export async function listSettlements(opts: { status?: SettlementStatus[]; driverId?: string; take?: number } = {}) {
  return db.driverSettlement.findMany({
    where: { ...(opts.status ? { status: { in: opts.status } } : {}), ...(opts.driverId ? { driverId: opts.driverId } : {}) },
    orderBy: { createdAt: "desc" },
    take: opts.take ?? 100,
    include: { driver: { select: { id: true, name: true } }, preparedBy: { select: { name: true } }, confirmedBy: { select: { name: true } }, _count: { select: { items: { where: { active: true } } } } },
  });
}
export type SettlementRow = Awaited<ReturnType<typeof listSettlements>>[number];

export async function getSettlement(id: string) {
  return db.driverSettlement.findUnique({
    where: { id },
    include: {
      driver: { select: { id: true, name: true, phone: true } },
      preparedBy: { select: { name: true } },
      confirmedBy: { select: { name: true } },
      items: {
        where: { active: true },
        orderBy: { order: { deliveredAt: "asc" } },
        include: { order: { select: { id: true, trackingCode: true, customerName: true, codAmount: true, codDiscrepancy: true, deliveredAt: true, merchant: { select: { name: true } } } } },
      },
    },
  });
}
export type SettlementFull = NonNullable<Awaited<ReturnType<typeof getSettlement>>>;
