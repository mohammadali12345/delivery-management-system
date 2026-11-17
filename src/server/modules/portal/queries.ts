// Merchant portal data. Every query is scoped to the signed-in merchant on the
// server (orderScope / merchantId from the session), and selects only fields a
// merchant may see — no staff names, internal notes, custody holders or finance drafts.
import "server-only";
import { authorize, ForbiddenError, type Actor } from "@/server/auth/guard";
import { db } from "@/server/db";
import { orderScope } from "@/server/modules/orders/scope";

function merchantIdOf(actor: Actor) {
  authorize(actor, "portal.access");
  if (!actor.merchantId) throw new ForbiddenError("portal.access");
  return actor.merchantId;
}

export async function portalOrder(actor: Actor, id: string) {
  merchantIdOf(actor);
  return db.order.findFirst({
    where: { AND: [orderScope(actor), { id }] },
    select: {
      id: true, trackingCode: true, barcode: true, externalRef: true, customerName: true, phone: true, address: true, city: true, notes: true,
      codAmount: true, codCollected: true, codDiscrepancy: true, deliveryFee: true, currency: true,
      status: true, returnStage: true, merchantFinStatus: true, postponedUntil: true, attemptCount: true,
      createdAt: true, pickedUpAt: true, receivedAt: true, dispatchedAt: true, deliveredAt: true, cancelledAt: true, returnedAt: true,
      zone: { select: { name: true } },
      events: { orderBy: { createdAt: "asc" }, select: { type: true, note: true, createdAt: true } },
    },
  });
}

/** Advances visible to the merchant: approved or paid only (drafts are internal calculations). */
export async function portalAdvances(actor: Actor) {
  const merchantId = merchantIdOf(actor);
  return db.merchantAdvance.findMany({
    where: { merchantId, status: { in: ["APPROVED", "PARTIALLY_PAID", "PAID"] } },
    orderBy: { approvedAt: "desc" },
    take: 50,
    select: {
      id: true, code: true, currency: true, status: true, grossCod: true, fees: true, offsets: true, netPayable: true, paidAmount: true, approvedAt: true,
      _count: { select: { items: { where: { active: true } } } },
      payments: { orderBy: { paidAt: "asc" }, select: { id: true, amount: true, method: true, reference: true, paidAt: true } },
    },
  });
}

/** Approved adjustments (charges and credits) — pending and rejected requests are internal. */
export async function portalAdjustments(actor: Actor) {
  const merchantId = merchantIdOf(actor);
  return db.financialAdjustment.findMany({
    where: { merchantId, status: { in: ["APPROVED", "PARTIALLY_OFFSET", "FULLY_OFFSET", "SETTLED_DIRECTLY"] } },
    orderBy: { decidedAt: "desc" },
    take: 50,
    select: { id: true, code: true, type: true, amount: true, currency: true, reason: true, status: true, decidedAt: true, order: { select: { id: true, trackingCode: true } } },
  });
}

/** Currencies the merchant has orders in (statements are per currency). */
export async function portalCurrencies(actor: Actor) {
  const merchantId = merchantIdOf(actor);
  const rows = await db.order.groupBy({ by: ["currency"], where: { merchantId }, _count: true });
  return rows.map((r) => r.currency);
}
