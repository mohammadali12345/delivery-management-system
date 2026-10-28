// Pickup batches and warehouse receipts: opening, refreshing and closing.
// Scans themselves go through the shared scan engine (modules/scanning).
import "server-only";
import { z } from "zod";
import { authorize, ForbiddenError, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db, type DbTx } from "@/server/db";
import { BUSINESS_TZ } from "@/lib/utils";
import { lockOrder, moveCustody } from "../custody/custody";

export class BatchError extends Error {
  constructor(
    message: string,
    readonly existingId?: string,
  ) {
    super(message);
    this.name = "BatchError";
  }
}

const PREFIX = { PICKUP: "PK", WAREHOUSE_RECEIPT: "WR", DISPATCH: "DS", RETURN_RECEIPT: "RR", MERCHANT_RETURN: "MR" } as const;
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TZ });

/** Next human-friendly code, e.g. PK-20261028-004. Serialised per prefix+day by an advisory lock. */
export async function nextBatchCode(tx: DbTx, type: keyof typeof PREFIX, at = new Date()) {
  const stem = `${PREFIX[type]}-${dayKey.format(at).replaceAll("-", "")}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${stem}))`;
  const last = await tx.batch.findFirst({ where: { code: { startsWith: `${stem}-` } }, orderBy: { code: "desc" }, select: { code: true } });
  const n = last ? Number(last.code.slice(stem.length + 1)) + 1 : 1;
  return `${stem}-${String(n).padStart(3, "0")}`;
}

/** Registered orders at the merchant that are not already expected in an open pickup. */
function collectableWhere(merchantId: string) {
  return {
    merchantId,
    status: "REGISTERED" as const,
    custody: "AT_MERCHANT" as const,
    batchItems: { none: { batch: { type: "PICKUP" as const, status: "OPEN" as const } } },
  };
}

// ── Pickup ───────────────────────────────────────────────────────────────────

export const CreatePickupSchema = z.object({
  merchantId: z.string().min(1, "Choose a merchant"),
  assigneeId: z.string().min(1, "Choose the pickup employee"),
  notes: z.string().trim().max(300).optional(),
});

export async function createPickupBatch(actor: Actor, raw: z.input<typeof CreatePickupSchema>) {
  authorize(actor, "pickup.scan");
  const input = CreatePickupSchema.parse(raw);
  if (actor.role === "PICKUP" && input.assigneeId !== actor.id) throw new ForbiddenError("pickup batches for other employees");

  const [merchant, assignee] = await Promise.all([
    db.merchant.findUnique({ where: { id: input.merchantId }, select: { id: true, name: true, status: true } }),
    db.user.findUnique({ where: { id: input.assigneeId }, select: { id: true, role: true, isActive: true } }),
  ]);
  if (!merchant || merchant.status !== "ACTIVE") throw new BatchError("Merchant not found or not active");
  if (!assignee || !assignee.isActive || assignee.role !== "PICKUP") throw new BatchError("The assignee must be an active pickup employee");

  const existing = await db.batch.findFirst({ where: { type: "PICKUP", status: "OPEN", merchantId: merchant.id }, select: { id: true, code: true } });
  if (existing) throw new BatchError(`${merchant.name} already has an open pickup batch (${existing.code})`, existing.id);

  try {
    return await db.$transaction(async (tx) => {
      const code = await nextBatchCode(tx, "PICKUP");
      const batch = await tx.batch.create({
        data: { code, type: "PICKUP", merchantId: merchant.id, assigneeId: assignee.id, openedById: actor.id, notes: input.notes || null },
        select: { id: true, code: true },
      });
      const orders = await tx.order.findMany({ where: collectableWhere(merchant.id), select: { id: true } });
      await tx.batchItem.createMany({ data: orders.map((o) => ({ batchId: batch.id, orderId: o.id, expected: true })) });
      await audit({ actorId: actor.id, action: "batch.pickup.open", entityType: "Batch", entityId: batch.id, after: { code, merchantId: merchant.id, assigneeId: assignee.id, expected: orders.length } }, tx);
      return { ...batch, expected: orders.length };
    });
  } catch (e) {
    // Lost a race against another open batch for this merchant (partial unique index).
    if (typeof e === "object" && e && "code" in e && e.code === "P2002") {
      const other = await db.batch.findFirst({ where: { type: "PICKUP", status: "OPEN", merchantId: merchant.id }, select: { id: true, code: true } });
      throw new BatchError(`${merchant.name} already has an open pickup batch${other ? ` (${other.code})` : ""}`, other?.id);
    }
    throw e;
  }
}

async function lockOpenBatch(tx: DbTx, batchId: string, type: "PICKUP" | "WAREHOUSE_RECEIPT") {
  const [b] = await tx.$queryRaw<{ id: string; code: string; type: string; status: string; assigneeId: string | null; merchantId: string | null }[]>`
    SELECT id, code, type, status, "assigneeId", "merchantId" FROM batches WHERE id = ${batchId} FOR UPDATE`;
  if (!b || b.type !== type) throw new BatchError("Batch not found");
  if (b.status !== "OPEN") throw new BatchError(`Batch ${b.code} is already ${b.status.toLowerCase()}`);
  return b;
}

/** Adds orders registered since the batch was opened to its expected list. */
export async function refreshPickupExpected(actor: Actor, batchId: string) {
  authorize(actor, "pickup.scan");
  return db.$transaction(async (tx) => {
    const b = await lockOpenBatch(tx, batchId, "PICKUP");
    if (actor.role === "PICKUP" && b.assigneeId !== actor.id) throw new ForbiddenError("pickup.scan (not your batch)");
    const orders = await tx.order.findMany({ where: collectableWhere(b.merchantId!), select: { id: true } });
    await tx.batchItem.createMany({ data: orders.map((o) => ({ batchId: b.id, orderId: o.id, expected: true })), skipDuplicates: true });
    return { added: orders.length };
  });
}

export const CloseBatchSchema = z.object({ note: z.string().trim().max(500).optional() });

/**
 * Closes a pickup batch after review. Expected orders that were not scanned are
 * marked MISSING on the batch; they physically stay at the merchant (custody and
 * lifecycle unchanged) and are expected again by the next pickup.
 */
export async function closePickupBatch(actor: Actor, batchId: string, raw: z.input<typeof CloseBatchSchema>) {
  authorize(actor, "pickup.scan");
  const { note } = CloseBatchSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const b = await lockOpenBatch(tx, batchId, "PICKUP");
    if (actor.role === "PICKUP" && b.assigneeId !== actor.id) throw new ForbiddenError("pickup.scan (not your batch)");
    const pending = await tx.batchItem.findMany({ where: { batchId, result: "PENDING" }, select: { id: true, orderId: true } });
    const collected = await tx.batchItem.count({ where: { batchId, result: { in: ["SCANNED", "UNEXPECTED"] } } });
    if (pending.length > 0 && (!note || note.length < 3)) throw new BatchError(`${pending.length} expected package(s) were not scanned — enter a note to confirm`);

    await tx.batchItem.updateMany({ where: { batchId, result: "PENDING" }, data: { result: "MISSING" } });
    for (const p of pending) {
      await tx.orderEvent.create({
        data: { orderId: p.orderId, type: "NOT_COLLECTED", dimension: "custody", note: `Not handed over in pickup ${b.code} — stays at merchant`, actorId: actor.id, batchId },
      });
    }
    const status = collected === 0 ? "CANCELLED" : "CLOSED";
    await tx.batch.update({ where: { id: batchId }, data: { status, closedAt: new Date(), closedById: actor.id, closeNote: note || null } });
    await audit({ actorId: actor.id, action: "batch.pickup.close", entityType: "Batch", entityId: batchId, after: { code: b.code, status, collected, notCollected: pending.length, note: note ?? null } }, tx);
    return { status, collected, notCollected: pending.length };
  });
}

// ── Warehouse receipt ────────────────────────────────────────────────────────

export const CreateReceiptSchema = z.object({ pickupBatchIds: z.array(z.string().min(1)).max(30) });

/**
 * Opens a receipt for CLOSED pickup batches. Expected = every package those
 * batches collected that is still with the pickup employee. With no batches it is
 * an exceptions receipt: every scan is "not expected" (found / stray packages).
 */
export async function createReceipt(actor: Actor, raw: z.input<typeof CreateReceiptSchema>) {
  authorize(actor, "warehouse.scan");
  const { pickupBatchIds } = CreateReceiptSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const ids = [...new Set(pickupBatchIds)];
    const pickups = ids.length
      ? await tx.$queryRaw<{ id: string; code: string; type: string; status: string; receivedInId: string | null }[]>`
          SELECT id, code, type, status, "receivedInId" FROM batches WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`
      : [];
    if (pickups.length !== ids.length) throw new BatchError("A selected pickup batch was not found");
    for (const p of pickups) {
      if (p.type !== "PICKUP") throw new BatchError(`${p.code} is not a pickup batch`);
      if (p.status !== "CLOSED") throw new BatchError(`${p.code} is still open — the pickup employee must close it first`);
      if (p.receivedInId) throw new BatchError(`${p.code} is already being received in another receipt`);
    }
    const code = await nextBatchCode(tx, "WAREHOUSE_RECEIPT");
    const receipt = await tx.batch.create({ data: { code, type: "WAREHOUSE_RECEIPT", assigneeId: actor.id, openedById: actor.id, notes: ids.length ? null : "Exceptions receipt (found / unexpected packages)" }, select: { id: true, code: true } });
    await tx.batch.updateMany({ where: { id: { in: ids } }, data: { receivedInId: receipt.id } });
    const items = await tx.batchItem.findMany({
      where: { batchId: { in: ids }, result: { in: ["SCANNED", "UNEXPECTED"] }, order: { custody: "WITH_PICKUP_AGENT" } },
      select: { orderId: true },
    });
    await tx.batchItem.createMany({ data: items.map((i) => ({ batchId: receipt.id, orderId: i.orderId, expected: true })), skipDuplicates: true });
    await audit({ actorId: actor.id, action: "batch.receipt.open", entityType: "Batch", entityId: receipt.id, after: { code, pickups: pickups.map((p) => p.code), expected: items.length } }, tx);
    return { ...receipt, expected: items.length };
  });
}

/**
 * Closes a receipt. Expected packages that were not scanned become custody MISSING
 * (still attributed to the pickup employee who last held them) and enter the
 * missing-packages queue. Scanning one in a later receipt marks it found.
 */
export async function closeReceipt(actor: Actor, batchId: string, raw: z.input<typeof CloseBatchSchema>) {
  authorize(actor, "warehouse.scan");
  const { note } = CloseBatchSchema.parse(raw);
  return db.$transaction(
    async (tx) => {
      const b = await lockOpenBatch(tx, batchId, "WAREHOUSE_RECEIPT");
      const pending = await tx.batchItem.findMany({ where: { batchId, result: "PENDING" }, select: { id: true, orderId: true }, orderBy: { orderId: "asc" } });
      const received = await tx.batchItem.count({ where: { batchId, result: { in: ["SCANNED", "UNEXPECTED"] } } });
      if (pending.length > 0 && (!note || note.length < 3)) throw new BatchError(`${pending.length} expected package(s) were not received — enter a note to confirm they are missing`);

      let missing = 0;
      for (const p of pending) {
        const order = await lockOrder(tx, p.orderId);
        await tx.batchItem.update({ where: { id: p.id }, data: { result: "MISSING" } });
        // Only packages still with the pickup employee become missing; anything that
        // moved elsewhere in the meantime (e.g. received in another receipt) is left alone.
        if (order && order.custody === "WITH_PICKUP_AGENT") {
          missing++;
          await moveCustody(tx, order, {
            to: "MISSING",
            toHolderId: order.custodyHolderId,
            actorId: actor.id,
            batchId,
            eventType: "MISSING",
            reason: `Not received at warehouse in ${b.code}${note ? ` — ${note}` : ""}`,
          });
        }
      }
      await tx.batch.update({ where: { id: batchId }, data: { status: "CLOSED", closedAt: new Date(), closedById: actor.id, closeNote: note || null } });
      await audit({ actorId: actor.id, action: "batch.receipt.close", entityType: "Batch", entityId: batchId, after: { code: b.code, received, missing, note: note ?? null } }, tx);
      return { received, missing };
    },
    { timeout: 30_000 },
  );
}
