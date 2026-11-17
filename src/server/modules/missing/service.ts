// Supervisor resolution of missing packages (custody MISSING).
//
// A missing package is normally "found" by scanning it in a warehouse receipt or
// a driver check-in. These two supervisor decisions cover what scanning cannot:
//
//   Found → the supervisor confirms the package is physically in the warehouse
//           (e.g. found on a shelf). Custody MISSING → AT_WAREHOUSE; the order
//           continues exactly as after a receipt / check-in scan.
//   Lost  → the package will not be recovered. Custody MISSING → LOST and
//           lifecycle → LOST (both terminal). The last responsible person stays
//           recorded as holder. Merchant finance is only flagged, never reversed:
//           what the merchant is owed for a lost package is a financial policy.
//
// Both need `missing.resolve` (Operations Manager, Super Admin), a written reason,
// and write custody, timeline and audit records in one transaction.
import "server-only";
import { z } from "zod";
import type { MerchantFinStatus } from "@/generated/prisma/enums";
import { cod, lifecycle, merchantFinance, returnStage } from "@/domain/state/order-states";
import { authorize, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { lockOrder, moveCustody } from "../custody/custody";
import { detachFromDraft } from "../finance/advances";

export class MissingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingError";
  }
}

export const ResolveSchema = z.object({
  orderId: z.string().min(1),
  reason: z.string().trim().min(3, "Describe what happened").max(500),
});

const DRIVER_SIDE = ["OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"];

export async function markFound(actor: Actor, raw: z.input<typeof ResolveSchema>) {
  authorize(actor, "missing.resolve");
  const input = ResolveSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const order = await lockOrder(tx, input.orderId);
    if (!order) throw new MissingError("Order not found");
    if (order.custody !== "MISSING") throw new MissingError("This package is not marked missing");
    const extra = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { returnStage: true, custodyHolder: { select: { name: true } } } });
    const now = new Date();
    let data;
    if (order.status === "CANCELLED") {
      // A return: it is now on the returns shelf, ready for the merchant handover.
      if (extra.returnStage !== "RECEIVED_AT_WAREHOUSE") returnStage.assert(extra.returnStage, "RECEIVED_AT_WAREHOUSE");
      data = { returnStage: "RECEIVED_AT_WAREHOUSE" as const, assignedBatchId: null };
    } else if (order.status === "PICKED_UP") {
      // Never received: this stands in for its warehouse receipt (eligible for an advance, like a receipt scan).
      lifecycle.assert(order.status, "IN_WAREHOUSE");
      const eligible = order.merchantFinStatus === "NOT_ELIGIBLE";
      if (eligible) merchantFinance.assert(order.merchantFinStatus, "ELIGIBLE");
      data = { status: "IN_WAREHOUSE" as const, receivedAt: now, ...(eligible ? { merchantFinStatus: "ELIGIBLE" as const } : {}) };
    } else if (order.status === "IN_WAREHOUSE") {
      data = { assignedBatchId: null };
    } else if (DRIVER_SIDE.includes(order.status)) {
      lifecycle.assert(order.status, "IN_WAREHOUSE");
      data = { status: "IN_WAREHOUSE" as const, assignedBatchId: null };
    } else {
      throw new MissingError(`Order is ${order.status.toLowerCase().replaceAll("_", " ")} — it cannot be marked found`);
    }
    const holder = extra.custodyHolder?.name ?? null;
    await moveCustody(tx, order, {
      to: "AT_WAREHOUSE",
      toHolderId: null,
      actorId: actor.id,
      eventType: "FOUND",
      reason: `Found — confirmed in the warehouse by ${actor.name}${holder ? ` (was last held by ${holder})` : ""}: ${input.reason}`,
      data,
      payload: { resolution: "FOUND", lastHolder: holder },
    });
    await audit({ actorId: actor.id, action: "missing.found", entityType: "Order", entityId: order.id, before: { custody: "MISSING", status: order.status, holderId: order.custodyHolderId }, after: { custody: "AT_WAREHOUSE", reason: input.reason } }, tx);
    return { trackingCode: order.trackingCode };
  });
}

/** Merchant-side effect of a loss: a flag only, never a reversal (same rule as a cancellation). */
function financeAfterLoss(current: MerchantFinStatus): MerchantFinStatus {
  if (current === "ELIGIBLE") return "NOT_ELIGIBLE";
  if (current === "ADVANCE_APPROVED" || current === "ADVANCE_PAID") return "ADJUSTMENT_PENDING";
  return current;
}

export async function markLost(actor: Actor, raw: z.input<typeof ResolveSchema>) {
  authorize(actor, "missing.resolve");
  const input = ResolveSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const order = await lockOrder(tx, input.orderId);
    if (!order) throw new MissingError("Order not found");
    if (order.custody !== "MISSING") throw new MissingError("Only a package marked missing can be declared lost");
    if (order.merchantFinStatus === "IN_ADVANCE_DRAFT") {
      await detachFromDraft(tx, order.id, actor.id, `package declared lost: ${input.reason}`, "NOT_ELIGIBLE");
      order.merchantFinStatus = "NOT_ELIGIBLE";
    }
    const extra = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { codStatus: true, custodyHolder: { select: { name: true } } } });
    lifecycle.assert(order.status, "LOST");
    const fin = financeAfterLoss(order.merchantFinStatus);
    if (fin !== order.merchantFinStatus) merchantFinance.assert(order.merchantFinStatus, fin);
    const codNext = extra.codStatus === "NOT_COLLECTED" ? "NOT_APPLICABLE" : extra.codStatus;
    if (codNext !== extra.codStatus) cod.assert(extra.codStatus, codNext);
    const holder = extra.custodyHolder?.name ?? null;
    // The responsible person stays the custody holder, so the loss remains attributed.
    await moveCustody(tx, order, {
      to: "LOST",
      toHolderId: order.custodyHolderId,
      actorId: actor.id,
      eventType: "LOST",
      reason: `Declared lost by ${actor.name}${holder ? ` (last held by ${holder})` : ""}: ${input.reason}`,
      data: {
        status: "LOST", merchantFinStatus: fin, codStatus: codNext, assignedBatchId: null, postponedUntil: null,
        cancelRequestedAt: null, cancelRequestedById: null, cancelRequestReason: null,
      },
      payload: { resolution: "LOST", lastHolder: holder },
    });
    if (fin === "ADJUSTMENT_PENDING") {
      await tx.orderEvent.create({ data: { orderId: order.id, type: "ADJUSTMENT_PENDING", dimension: "finance", fromState: order.merchantFinStatus, toState: fin, note: "Merchant was already advanced for this lost package — accounting must review (nothing reversed automatically)", actorId: actor.id } });
    }
    await audit({ actorId: actor.id, action: "missing.lost", entityType: "Order", entityId: order.id, before: { custody: "MISSING", status: order.status, merchantFinStatus: order.merchantFinStatus, holderId: order.custodyHolderId }, after: { custody: "LOST", status: "LOST", merchantFinStatus: fin, reason: input.reason } }, tx);
    return { trackingCode: order.trackingCode, merchantFinStatus: fin };
  });
}
