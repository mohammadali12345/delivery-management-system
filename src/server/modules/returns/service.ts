// Return check-ins (driver → warehouse) and merchant handovers (warehouse →
// merchant): opening and closing. Scans go through the shared scan engine
// (scanning/return-handlers). Physical movements only — no financial effect.
import "server-only";
import { z } from "zod";
import { hasPermission } from "@/domain/permissions";
import { authorize, ForbiddenError, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db, type DbTx } from "@/server/db";
import { BatchError, nextBatchCode } from "../batches/service";
import { lockOrder, moveCustody } from "../custody/custody";

function isUniqueViolation(e: unknown) {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: unknown }).code === "P2002";
}

async function lockOpen(tx: DbTx, batchId: string, type: "RETURN_RECEIPT" | "MERCHANT_RETURN") {
  const [b] = await tx.$queryRaw<{ id: string; code: string; type: string; status: string; assigneeId: string | null; merchantId: string | null }[]>`
    SELECT id, code, type, status, "assigneeId", "merchantId" FROM batches WHERE id = ${batchId} FOR UPDATE`;
  if (!b || b.type !== type) throw new BatchError("Batch not found");
  if (b.status !== "OPEN") throw new BatchError(`Batch ${b.code} is already ${b.status.toLowerCase()}`);
  return b;
}

// ── Return check-in (driver → warehouse) ─────────────────────────────────────

/** Everything a driver still holds that was not delivered (returns, failed and postponed). */
export function heldByDriverWhere(driverId: string) {
  return { custody: "WITH_DRIVER" as const, custodyHolderId: driverId, status: { not: "DELIVERED" as const } };
}

export const CreateReturnReceiptSchema = z.object({ driverId: z.string().min(1, "Choose the driver") });

export async function createReturnReceipt(actor: Actor, raw: z.input<typeof CreateReturnReceiptSchema>) {
  authorize(actor, "returns.scan");
  const { driverId } = CreateReturnReceiptSchema.parse(raw);
  const driver = await db.user.findUnique({ where: { id: driverId }, select: { id: true, name: true, role: true } });
  if (!driver || driver.role !== "DRIVER") throw new BatchError("Choose a driver");
  const existing = await db.batch.findFirst({ where: { type: "RETURN_RECEIPT", status: "OPEN", assigneeId: driverId }, select: { id: true, code: true } });
  if (existing) throw new BatchError(`${driver.name} already has an open check-in (${existing.code})`, existing.id);
  try {
    return await db.$transaction(async (tx) => {
      const code = await nextBatchCode(tx, "RETURN_RECEIPT");
      const batch = await tx.batch.create({ data: { code, type: "RETURN_RECEIPT", assigneeId: driverId, openedById: actor.id }, select: { id: true, code: true } });
      const orders = await tx.order.findMany({ where: heldByDriverWhere(driverId), select: { id: true } });
      await tx.batchItem.createMany({ data: orders.map((o) => ({ batchId: batch.id, orderId: o.id, expected: true })) });
      await audit({ actorId: actor.id, action: "batch.return_receipt.open", entityType: "Batch", entityId: batch.id, after: { code, driverId, expected: orders.length } }, tx);
      return { ...batch, expected: orders.length };
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const other = await db.batch.findFirst({ where: { type: "RETURN_RECEIPT", status: "OPEN", assigneeId: driverId }, select: { id: true, code: true } });
    throw new BatchError(`${driver.name} already has an open check-in${other ? ` (${other.code})` : ""}`, other?.id);
  }
}

export const CloseReturnReceiptSchema = z.object({
  note: z.string().trim().max(500).optional(),
  /** Ops approved that the driver keeps the unscanned (not cancelled) packages overnight (OPEN_QUESTIONS #10). */
  keepWithDriver: z.boolean().optional(),
});

/**
 * Closes a check-in. Packages the driver should have brought back but did not
 * become MISSING (still attributed to the driver), unless operations approved
 * that the driver keeps undelivered, non-cancelled packages for the next day.
 * Cancelled packages can never be kept: they must come back.
 */
export async function closeReturnReceipt(actor: Actor, batchId: string, raw: z.input<typeof CloseReturnReceiptSchema>) {
  authorize(actor, "returns.scan");
  const { note, keepWithDriver } = CloseReturnReceiptSchema.parse(raw);
  if (keepWithDriver && !hasPermission(actor.role, "dispatch.manage")) throw new ForbiddenError("dispatch.manage (approve packages kept by driver)");
  return db.$transaction(
    async (tx) => {
      const b = await lockOpen(tx, batchId, "RETURN_RECEIPT");
      const pending = await tx.batchItem.findMany({ where: { batchId, result: "PENDING" }, select: { id: true, orderId: true }, orderBy: { orderId: "asc" } });
      const received = await tx.batchItem.count({ where: { batchId, result: { in: ["SCANNED", "UNEXPECTED"] } } });
      if (pending.length > 0 && (!note || note.length < 3)) throw new BatchError(`${pending.length} package(s) were not brought back — enter a note to confirm`);

      let missing = 0;
      let kept = 0;
      for (const p of pending) {
        const order = await lockOrder(tx, p.orderId);
        await tx.batchItem.update({ where: { id: p.id }, data: { result: "MISSING" } });
        if (!order || order.custody !== "WITH_DRIVER") continue; // moved meanwhile (e.g. delivered)
        if (keepWithDriver && order.status !== "CANCELLED") {
          kept++;
          await tx.orderEvent.create({ data: { orderId: order.id, type: "KEPT_BY_DRIVER", dimension: "custody", note: `Driver keeps it until the next run (approved in ${b.code}): ${note}`, actorId: actor.id, batchId } });
          continue;
        }
        missing++;
        await moveCustody(tx, order, {
          to: "MISSING",
          toHolderId: order.custodyHolderId,
          actorId: actor.id,
          batchId,
          eventType: "MISSING",
          reason: `Not brought back in ${b.code}${note ? ` — ${note}` : ""}`,
        });
      }
      await tx.batch.update({ where: { id: batchId }, data: { status: "CLOSED", closedAt: new Date(), closedById: actor.id, closeNote: note || null } });
      await audit({ actorId: actor.id, action: "batch.return_receipt.close", entityType: "Batch", entityId: batchId, after: { code: b.code, received, missing, kept, note: note ?? null } }, tx);
      return { received, missing, kept };
    },
    { timeout: 30_000 },
  );
}

// ── Merchant handover (warehouse → merchant) ─────────────────────────────────

/** Cancelled packages of a merchant that are in the warehouse and not handed back yet. */
export function returnableWhere(merchantId: string) {
  return { merchantId, status: "CANCELLED" as const, custody: "AT_WAREHOUSE" as const, returnStage: { in: ["RECEIVED_AT_WAREHOUSE" as const, "READY_FOR_MERCHANT" as const] } };
}

export const CreateMerchantReturnSchema = z.object({
  merchantId: z.string().min(1, "Choose a merchant"),
  assigneeId: z.string().min(1, "Choose who hands the packages over"),
});

export async function createMerchantReturn(actor: Actor, raw: z.input<typeof CreateMerchantReturnSchema>) {
  authorize(actor, "returns.handover");
  const input = CreateMerchantReturnSchema.parse(raw);
  if (actor.role === "PICKUP" && input.assigneeId !== actor.id) throw new ForbiddenError("returns.handover for other employees");
  const [merchant, assignee] = await Promise.all([
    db.merchant.findUnique({ where: { id: input.merchantId }, select: { id: true, name: true } }),
    db.user.findUnique({ where: { id: input.assigneeId }, select: { id: true, role: true, isActive: true } }),
  ]);
  if (!merchant) throw new BatchError("Merchant not found");
  if (!assignee || !assignee.isActive || !hasPermission(assignee.role, "returns.handover")) throw new BatchError("The assignee must be an active employee allowed to hand over returns");
  const existing = await db.batch.findFirst({ where: { type: "MERCHANT_RETURN", status: "OPEN", merchantId: merchant.id }, select: { id: true, code: true } });
  if (existing) throw new BatchError(`${merchant.name} already has an open handover (${existing.code})`, existing.id);
  try {
    return await db.$transaction(async (tx) => {
      const code = await nextBatchCode(tx, "MERCHANT_RETURN");
      const batch = await tx.batch.create({ data: { code, type: "MERCHANT_RETURN", merchantId: merchant.id, assigneeId: assignee.id, openedById: actor.id }, select: { id: true, code: true } });
      const orders = await tx.order.findMany({ where: returnableWhere(merchant.id), select: { id: true, returnStage: true } });
      await tx.batchItem.createMany({ data: orders.map((o) => ({ batchId: batch.id, orderId: o.id, expected: true })) });
      const staged = orders.filter((o) => o.returnStage === "RECEIVED_AT_WAREHOUSE").map((o) => o.id);
      if (staged.length) {
        await tx.order.updateMany({ where: { id: { in: staged } }, data: { returnStage: "READY_FOR_MERCHANT" } });
        await tx.orderEvent.createMany({ data: staged.map((orderId) => ({ orderId, type: "READY_FOR_MERCHANT", dimension: "return", fromState: "RECEIVED_AT_WAREHOUSE", toState: "READY_FOR_MERCHANT", note: `Prepared for handover in ${code}`, actorId: actor.id, batchId: batch.id })) });
      }
      await audit({ actorId: actor.id, action: "batch.merchant_return.open", entityType: "Batch", entityId: batch.id, after: { code, merchantId: merchant.id, assigneeId: assignee.id, expected: orders.length } }, tx);
      return { ...batch, expected: orders.length };
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const other = await db.batch.findFirst({ where: { type: "MERCHANT_RETURN", status: "OPEN", merchantId: merchant.id }, select: { id: true, code: true } });
    throw new BatchError(`${merchant.name} already has an open handover${other ? ` (${other.code})` : ""}`, other?.id);
  }
}

/** Closes a handover. Packages not handed over stay in the warehouse, ready for the next one. */
export async function closeMerchantReturn(actor: Actor, batchId: string, note?: string) {
  authorize(actor, "returns.handover");
  return db.$transaction(async (tx) => {
    const b = await lockOpen(tx, batchId, "MERCHANT_RETURN");
    if (actor.role === "PICKUP" && b.assigneeId !== actor.id) throw new ForbiddenError("returns.handover (not your batch)");
    const pending = await tx.batchItem.findMany({ where: { batchId, result: "PENDING" }, select: { orderId: true } });
    const handed = await tx.batchItem.count({ where: { batchId, result: { in: ["SCANNED", "UNEXPECTED"] } } });
    if (pending.length > 0 && (!note || note.trim().length < 3)) throw new BatchError(`${pending.length} package(s) were not handed over — enter a note to confirm`);
    await tx.batchItem.updateMany({ where: { batchId, result: "PENDING" }, data: { result: "MISSING" } });
    if (pending.length) {
      await tx.orderEvent.createMany({ data: pending.map((p) => ({ orderId: p.orderId, type: "NOT_HANDED_OVER", dimension: "return", note: `Not handed over in ${b.code} — stays in the warehouse`, actorId: actor.id, batchId })) });
    }
    const status = handed === 0 ? "CANCELLED" : "CLOSED";
    await tx.batch.update({ where: { id: batchId }, data: { status, closedAt: new Date(), closedById: actor.id, closeNote: note?.trim() || null } });
    await audit({ actorId: actor.id, action: "batch.merchant_return.close", entityType: "Batch", entityId: batchId, after: { code: b.code, status, handed, notHanded: pending.length, note: note ?? null } }, tx);
    return { status, handed, notHanded: pending.length };
  });
}
