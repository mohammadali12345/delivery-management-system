// Delivery outcomes recorded by drivers, and order cancellations.
//
// Driver actions (delivered / failed / postponed / cancellation requested) are
// valid only while the driver physically holds the package. Each is stored as an
// append-only DeliveryAttempt keyed by a client action id, so a retried request
// replays instead of recording twice.
//
// Cancelling is an Ops decision (OPEN_QUESTIONS #11: the driver requests, Ops
// confirms). It changes lifecycle and the return track only. If the merchant was
// already advanced, the order is flagged ADJUSTMENT_PENDING for accounting —
// nothing is reversed or posted automatically.
import "server-only";
import { z } from "zod";
import type { DeliveryOutcome, MerchantFinStatus } from "@/generated/prisma/enums";
import { CURRENCY_DP, toDecimal } from "@/domain/money";
import { hasPermission } from "@/domain/permissions";
import { cod, lifecycle, merchantFinance, returnStage } from "@/domain/state/order-states";
import { authorize, ForbiddenError, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db, type DbTx } from "@/server/db";
import { lockOrder, moveCustody } from "../custody/custody";
import { detachFromDraft } from "../finance/advances";

export class DeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeliveryError";
  }
}

/** Reasons a driver can pick for a failed attempt. */
export const FAILED_REASONS = [
  "Customer not answering",
  "Customer not available",
  "Wrong or incomplete address",
  "Customer asked to come later",
  "Area not reachable",
  "Other",
] as const;

/** Reasons for a cancellation (return to merchant). */
export const CANCEL_REASONS = [
  "Customer refused the package",
  "Customer cancelled the order",
  "Wrong item or damaged",
  "Unreachable after several attempts",
  "Merchant asked to cancel",
  "Other",
] as const;

/** Reasons the collected COD can differ from the expected amount. */
export const COD_DIFF_REASONS = ["Customer paid less", "Partial delivery (some items refused)", "Customer paid more", "Other"] as const;

/** Failed attempts after which an order needs Ops review (OPEN_QUESTIONS #11 default). */
export const MAX_FAILED_ATTEMPTS = 3;

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export const OutcomeSchema = z
  .object({
    orderId: z.string().min(1),
    clientActionId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Invalid action id"),
    outcome: z.enum(["DELIVERED", "FAILED", "POSTPONED", "CANCEL_REQUESTED"]),
    reason: z.string().trim().max(200).optional(),
    note: z.string().trim().max(500).optional(),
    codCollected: z.string().trim().max(20).optional(),
    postponedUntil: z.string().regex(isoDate, "Choose a date").optional(),
  })
  .superRefine((v, ctx) => {
    if (v.outcome !== "DELIVERED" && !v.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "Choose a reason" });
    if (v.outcome === "DELIVERED" && !v.codCollected) ctx.addIssue({ code: "custom", path: ["codCollected"], message: "Enter the amount collected" });
    if (v.outcome === "POSTPONED" && !v.postponedUntil) ctx.addIssue({ code: "custom", path: ["postponedUntil"], message: "Choose the new delivery date" });
    if (v.reason === "Other" && (!v.note || v.note.length < 3)) ctx.addIssue({ code: "custom", path: ["note"], message: "Describe the reason" });
  });
export type OutcomeInput = z.input<typeof OutcomeSchema>;

export type OutcomeResult = { attemptId: string; replay: boolean; outcome: DeliveryOutcome; codDiscrepancy: boolean };

const OPEN_DELIVERY = ["OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"] as const;

/** Drivers act on packages they hold; Ops may record on a driver's behalf with a note. */
function assertMayRecord(actor: Actor, order: { custody: string; custodyHolderId: string | null }, note?: string) {
  authorize(actor, "delivery.update");
  if (actor.role === "DRIVER") {
    if (order.custody !== "WITH_DRIVER" || order.custodyHolderId !== actor.id) throw new ForbiddenError("delivery.update (package not with you)");
    return;
  }
  if (!hasPermission(actor.role, "dispatch.manage")) throw new ForbiddenError("delivery.update (on behalf of a driver)");
  if (!note || note.length < 3) throw new DeliveryError("Recording on behalf of the driver needs a note (who reported it and how)");
}

function parseCollected(raw: string, currency: "USD" | "LBP") {
  let d;
  try {
    d = toDecimal(raw.replaceAll(",", ""));
  } catch {
    throw new DeliveryError("Enter a valid amount");
  }
  if (!d.isFinite() || d.isNegative()) throw new DeliveryError("The amount cannot be negative");
  if (d.decimalPlaces() > CURRENCY_DP[currency]) throw new DeliveryError(currency === "LBP" ? "LBP amounts have no decimals" : "Use at most 2 decimals");
  return d;
}

export async function recordOutcome(actor: Actor, raw: OutcomeInput): Promise<OutcomeResult> {
  const input = OutcomeSchema.parse(raw);
  const prior = await db.deliveryAttempt.findUnique({ where: { clientActionId: input.clientActionId } });
  if (prior) {
    if (prior.orderId !== input.orderId || prior.outcome !== input.outcome) throw new DeliveryError("This action id was already used for a different action");
    const o = await db.order.findUniqueOrThrow({ where: { id: prior.orderId }, select: { codDiscrepancy: true } });
    return { attemptId: prior.id, replay: true, outcome: prior.outcome, codDiscrepancy: o.codDiscrepancy };
  }

  try {
    return await db.$transaction(async (tx) => {
      const locked = await lockOrder(tx, input.orderId);
      if (!locked) throw new DeliveryError("Order not found");
      const order = await tx.order.findUniqueOrThrow({
        where: { id: locked.id },
        select: { codAmount: true, currency: true, codStatus: true, attemptCount: true, cancelRequestedAt: true, trackingCode: true },
      });
      assertMayRecord(actor, locked, input.note);
      if (locked.custody !== "WITH_DRIVER") throw new DeliveryError("The package is not out with a driver");
      if (!(OPEN_DELIVERY as readonly string[]).includes(locked.status)) throw new DeliveryError(`Order is ${locked.status.toLowerCase().replaceAll("_", " ")} — no delivery action possible`);
      const driverId = locked.custodyHolderId!;
      const run = await tx.batchItem.findFirst({ where: { orderId: locked.id, result: "SCANNED", batch: { type: "DISPATCH" } }, orderBy: { scannedAt: "desc" }, select: { batchId: true } });
      const now = new Date();
      const onBehalf = actor.id !== driverId ? ` (recorded by ${actor.name})` : "";
      let codDiscrepancy = false;
      let collected: string | null = null;

      if (input.outcome === "DELIVERED") {
        const amount = parseCollected(input.codCollected!, order.currency);
        const expected = toDecimal(order.codAmount.toString());
        codDiscrepancy = !amount.equals(expected);
        if (codDiscrepancy && !input.reason) throw new DeliveryError("The amount differs from the COD — choose a reason");
        collected = amount.toFixed(2);
        if (locked.status !== "OUT_FOR_DELIVERY") lifecycle.assert(locked.status, "OUT_FOR_DELIVERY");
        lifecycle.assert("OUT_FOR_DELIVERY", "DELIVERED");
        const codNext = amount.isZero() ? "NOT_APPLICABLE" : "HELD_BY_DRIVER";
        cod.assert(order.codStatus, codNext);
        await moveCustody(tx, locked, {
          to: "DELIVERED_TO_RECIPIENT",
          toHolderId: null,
          actorId: actor.id,
          batchId: run?.batchId,
          eventType: "DELIVERED",
          reason: `Delivered to recipient${onBehalf}`,
          data: {
            status: "DELIVERED", deliveredAt: now, codCollected: collected, codDiscrepancy, codStatus: codNext, postponedUntil: null,
            cancelRequestedAt: null, cancelRequestedById: null, cancelRequestReason: null,
          },
          payload: { codExpected: expected.toFixed(2), codCollected: collected, currency: order.currency, ...(codDiscrepancy ? { discrepancyReason: input.reason } : {}) },
        });
      } else if (input.outcome === "FAILED") {
        if (locked.status !== "ATTEMPTED") lifecycle.assert(locked.status, "ATTEMPTED");
        await tx.order.update({ where: { id: locked.id }, data: { status: "ATTEMPTED", attemptCount: { increment: 1 }, postponedUntil: null, version: { increment: 1 } } });
        await tx.orderEvent.create({ data: { orderId: locked.id, type: "ATTEMPT_FAILED", dimension: "lifecycle", fromState: locked.status, toState: "ATTEMPTED", note: `${input.reason}${input.note ? ` — ${input.note}` : ""}${onBehalf}`, actorId: actor.id, batchId: run?.batchId } });
      } else if (input.outcome === "POSTPONED") {
        const until = new Date(`${input.postponedUntil}T12:00:00Z`);
        const today = new Date(); today.setUTCHours(0, 0, 0, 0);
        if (until < today) throw new DeliveryError("The new date cannot be in the past");
        if (locked.status !== "POSTPONED") lifecycle.assert(locked.status, "POSTPONED");
        await tx.order.update({ where: { id: locked.id }, data: { status: "POSTPONED", postponedUntil: until, version: { increment: 1 } } });
        await tx.orderEvent.create({ data: { orderId: locked.id, type: "POSTPONED", dimension: "lifecycle", fromState: locked.status, toState: "POSTPONED", note: `Until ${input.postponedUntil}: ${input.reason}${input.note ? ` — ${input.note}` : ""}${onBehalf}`, actorId: actor.id, batchId: run?.batchId } });
      } else {
        if (order.cancelRequestedAt) throw new DeliveryError("A cancellation was already requested — operations will confirm it");
        await tx.order.update({ where: { id: locked.id }, data: { cancelRequestedAt: now, cancelRequestedById: actor.id, cancelRequestReason: `${input.reason}${input.note ? ` — ${input.note}` : ""}`, version: { increment: 1 } } });
        await tx.orderEvent.create({ data: { orderId: locked.id, type: "CANCEL_REQUESTED", dimension: "lifecycle", note: `Cancellation requested: ${input.reason}${input.note ? ` — ${input.note}` : ""}${onBehalf}`, actorId: actor.id, batchId: run?.batchId } });
      }

      const attempt = await tx.deliveryAttempt.create({
        data: {
          clientActionId: input.clientActionId, orderId: locked.id, driverId, recordedById: actor.id, batchId: run?.batchId ?? null,
          outcome: input.outcome, reason: input.reason ?? null, note: input.note || null, currency: order.currency,
          codExpected: order.codAmount, codCollected: collected,
          postponedUntil: input.postponedUntil ? new Date(`${input.postponedUntil}T12:00:00Z`) : null,
        },
        select: { id: true },
      });
      await audit({ actorId: actor.id, action: `delivery.${input.outcome.toLowerCase()}`, entityType: "Order", entityId: locked.id, after: { trackingCode: order.trackingCode, reason: input.reason ?? null, codCollected: collected, codDiscrepancy, onBehalfOf: actor.id !== driverId ? driverId : null } }, tx);
      return { attemptId: attempt.id, replay: false, outcome: input.outcome, codDiscrepancy };
    });
  } catch (e) {
    // The same action id committed by a racing request: replay it.
    if (typeof e === "object" && e && "code" in e && e.code === "P2002") {
      const again = await db.deliveryAttempt.findUnique({ where: { clientActionId: input.clientActionId } });
      if (again && again.orderId === input.orderId && again.outcome === input.outcome) {
        const o = await db.order.findUniqueOrThrow({ where: { id: again.orderId }, select: { codDiscrepancy: true } });
        return { attemptId: again.id, replay: true, outcome: again.outcome, codDiscrepancy: o.codDiscrepancy };
      }
    }
    throw e;
  }
}

// ── Cancellation (Ops) ───────────────────────────────────────────────────────

export const CancelSchema = z.object({
  orderId: z.string().min(1),
  reason: z.string().trim().min(3, "Give a reason").max(300),
});

const CANCELLABLE = ["IN_WAREHOUSE", "OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"] as const;

/** Merchant-side effect of a cancellation: a flag only, never a reversal. */
function financeAfterCancel(current: MerchantFinStatus): MerchantFinStatus {
  if (current === "ELIGIBLE") return "NOT_ELIGIBLE";
  if (current === "ADVANCE_APPROVED" || current === "ADVANCE_PAID") return "ADJUSTMENT_PENDING";
  return current;
}

/**
 * Cancels a collected order (it will be returned to the merchant). Use void for
 * orders never collected. Confirms a pending driver request when there is one.
 */
export async function cancelOrder(actor: Actor, raw: z.input<typeof CancelSchema>, tx?: DbTx) {
  authorize(actor, "orders.cancel");
  const input = CancelSchema.parse(raw);
  const work = async (tx: DbTx) => {
    const locked = await lockOrder(tx, input.orderId);
    if (!locked) throw new DeliveryError("Order not found");
    if (!(CANCELLABLE as readonly string[]).includes(locked.status)) {
      throw new DeliveryError(locked.status === "REGISTERED" ? "Not collected yet — void it instead" : `Order is ${locked.status.toLowerCase().replaceAll("_", " ")} — it cannot be cancelled`);
    }
    // A draft advance is only a calculation: the cancelled order simply leaves it.
    if (locked.merchantFinStatus === "IN_ADVANCE_DRAFT") {
      await detachFromDraft(tx, locked.id, actor.id, `order cancelled: ${input.reason}`, "NOT_ELIGIBLE");
      locked.merchantFinStatus = "NOT_ELIGIBLE";
    }
    const order = await tx.order.findUniqueOrThrow({
      where: { id: locked.id },
      select: { codStatus: true, returnStage: true, assignedBatchId: true, cancelRequestedAt: true, cancelRequestReason: true, trackingCode: true },
    });
    lifecycle.assert(locked.status, "CANCELLED");
    const fin = financeAfterCancel(locked.merchantFinStatus);
    if (fin !== locked.merchantFinStatus) merchantFinance.assert(locked.merchantFinStatus, fin);
    if (order.codStatus !== "NOT_COLLECTED") throw new DeliveryError("COD was already collected for this order");
    cod.assert(order.codStatus, "NOT_APPLICABLE");
    returnStage.assert(order.returnStage, "RETURN_PENDING");
    const inWarehouse = locked.custody === "AT_WAREHOUSE";
    const stage = inWarehouse ? "RECEIVED_AT_WAREHOUSE" : "RETURN_PENDING";

    // A package still waiting in a dispatch run must not be loaded any more.
    if (order.assignedBatchId && inWarehouse) {
      await tx.batchItem.deleteMany({ where: { batchId: order.assignedBatchId, orderId: locked.id, result: "PENDING" } });
    }
    const now = new Date();
    await tx.order.update({
      where: { id: locked.id },
      data: {
        status: "CANCELLED", cancelledAt: now, cancelReason: input.reason, returnStage: stage, codStatus: "NOT_APPLICABLE",
        merchantFinStatus: fin, assignedBatchId: inWarehouse ? null : undefined,
        cancelRequestedAt: null, cancelRequestedById: null, cancelRequestReason: null, version: { increment: 1 },
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId: locked.id, type: "CANCELLED", dimension: "lifecycle", fromState: locked.status, toState: "CANCELLED",
        note: `${order.cancelRequestedAt ? "Cancellation confirmed" : "Cancelled"}: ${input.reason}${inWarehouse ? " — on the returns shelf" : " — the driver must bring it back"}`,
        actorId: actor.id,
      },
    });
    if (fin === "ADJUSTMENT_PENDING") {
      await tx.orderEvent.create({ data: { orderId: locked.id, type: "ADJUSTMENT_PENDING", dimension: "finance", fromState: locked.merchantFinStatus, toState: fin, note: "Merchant was already advanced for this order — accounting must review an adjustment (nothing reversed automatically)", actorId: actor.id } });
    }
    await audit({ actorId: actor.id, action: "order.cancel", entityType: "Order", entityId: locked.id, before: { status: locked.status, merchantFinStatus: locked.merchantFinStatus, request: order.cancelRequestReason }, after: { status: "CANCELLED", returnStage: stage, merchantFinStatus: fin, reason: input.reason } }, tx);
    return { trackingCode: order.trackingCode, returnStage: stage, merchantFinStatus: fin };
  };
  return tx ? work(tx) : db.$transaction(work);
}

/** Ops declines a driver's cancellation request; the driver keeps trying. */
export async function rejectCancelRequest(actor: Actor, raw: z.input<typeof CancelSchema>) {
  authorize(actor, "orders.cancel");
  const input = CancelSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const locked = await lockOrder(tx, input.orderId);
    if (!locked) throw new DeliveryError("Order not found");
    const o = await tx.order.findUniqueOrThrow({ where: { id: locked.id }, select: { cancelRequestedAt: true, cancelRequestReason: true } });
    if (!o.cancelRequestedAt) throw new DeliveryError("There is no pending cancellation request");
    await tx.order.update({ where: { id: locked.id }, data: { cancelRequestedAt: null, cancelRequestedById: null, cancelRequestReason: null, version: { increment: 1 } } });
    await tx.orderEvent.create({ data: { orderId: locked.id, type: "CANCEL_REJECTED", dimension: "lifecycle", note: `Cancellation request declined: ${input.reason}`, actorId: actor.id } });
    await audit({ actorId: actor.id, action: "order.cancel_request.reject", entityType: "Order", entityId: locked.id, before: { request: o.cancelRequestReason }, after: { reason: input.reason } }, tx);
  });
}

// ── Correction of a delivery recorded by mistake (supervisor) ─────────────────

/**
 * Undoes a delivery recorded by mistake (wrong package tapped, customer did not
 * actually receive it). Allowed only while the cash has not been settled or put in
 * a settlement: the package goes back to the driver who recorded it, the COD is no
 * longer counted as collected, and the original delivery attempt stays in history.
 */
export async function correctDelivery(actor: Actor, raw: z.input<typeof CancelSchema>) {
  authorize(actor, "delivery.correct");
  const input = CancelSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const locked = await lockOrder(tx, input.orderId);
    if (!locked) throw new DeliveryError("Order not found");
    if (locked.status !== "DELIVERED") throw new DeliveryError("Only a delivered order can be corrected");
    const o = await tx.order.findUniqueOrThrow({
      where: { id: locked.id },
      select: { driverId: true, codStatus: true, codCollected: true, trackingCode: true, deliveredAt: true, driver: { select: { name: true, isActive: true } }, settlementItems: { where: { active: true }, select: { settlement: { select: { code: true } } } } },
    });
    if (o.codStatus === "SETTLED") throw new DeliveryError("The cash for this delivery was already settled — correct it with an accounting adjustment instead");
    if (o.settlementItems.length) throw new DeliveryError(`This delivery is in settlement ${o.settlementItems[0]!.settlement.code} — void that settlement first`);
    if (!o.driverId || !o.driver?.isActive) throw new DeliveryError("The driver who recorded this delivery is no longer active");
    lifecycle.assert("DELIVERED", "OUT_FOR_DELIVERY");
    cod.assert(o.codStatus, "NOT_COLLECTED");
    await moveCustody(tx, locked, {
      to: "WITH_DRIVER",
      toHolderId: o.driverId,
      actorId: actor.id,
      eventType: "DELIVERY_CORRECTED",
      reason: `Delivery undone by ${actor.name} — back with ${o.driver.name}: ${input.reason}`,
      data: { status: "OUT_FOR_DELIVERY", deliveredAt: null, codCollected: null, codDiscrepancy: false, codStatus: "NOT_COLLECTED" },
      payload: { previousCodCollected: o.codCollected?.toFixed(2) ?? null, previousDeliveredAt: o.deliveredAt?.toISOString() ?? null },
    });
    await audit({ actorId: actor.id, action: "delivery.correct", entityType: "Order", entityId: locked.id, before: { status: "DELIVERED", codStatus: o.codStatus, codCollected: o.codCollected?.toFixed(2) ?? null }, after: { status: "OUT_FOR_DELIVERY", custodyHolderId: o.driverId, reason: input.reason } }, tx);
    return { trackingCode: o.trackingCode };
  });
}
