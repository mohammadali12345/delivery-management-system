// Dispatch runs: assigning verified warehouse packages to drivers, reassigning
// them, and closing a run after loading. Assignment never moves a package — only
// the loading scan (scanning/dispatch-handler) hands it to the driver.
//
// An order is in at most one open run: orders.assignedBatchId points at it, set
// and cleared only here (and by the return check-in), always under the order's
// row lock. A driver has at most one open run (partial unique index).
import "server-only";
import { z } from "zod";
import { authorize, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db, type DbTx } from "@/server/db";
import { BatchError, nextBatchCode } from "../batches/service";
import { lockOrder } from "../custody/custody";

export const AssignSchema = z.object({
  driverId: z.string().min(1, "Choose a driver"),
  orderIds: z.array(z.string().min(1)).min(1, "Select at least one order").max(500, "Assign at most 500 orders at a time"),
  /** Required to move orders that are already assigned to another driver's run. */
  reassignReason: z.string().trim().max(300).optional(),
});

export type AssignOutcome = {
  batchId: string;
  batchCode: string;
  assigned: number;
  reassigned: number;
  skipped: { trackingCode: string; reason: string }[];
};

async function activeDriver(tx: DbTx, driverId: string) {
  const d = await tx.user.findUnique({ where: { id: driverId }, select: { id: true, name: true, role: true, isActive: true } });
  if (!d || d.role !== "DRIVER" || !d.isActive) throw new BatchError("The driver must be an active driver account");
  return d;
}

/** Locks (or creates) the driver's open dispatch run. */
async function openRunFor(tx: DbTx, actor: Actor, driverId: string) {
  const [existing] = await tx.$queryRaw<{ id: string; code: string }[]>`
    SELECT id, code FROM batches WHERE type = 'DISPATCH' AND status = 'OPEN' AND "assigneeId" = ${driverId} FOR UPDATE`;
  if (existing) return existing;
  const code = await nextBatchCode(tx, "DISPATCH");
  const run = await tx.batch.create({ data: { code, type: "DISPATCH", assigneeId: driverId, openedById: actor.id }, select: { id: true, code: true } });
  await audit({ actorId: actor.id, action: "batch.dispatch.open", entityType: "Batch", entityId: run.id, after: { code, driverId } }, tx);
  return run;
}

/**
 * Assigns warehouse packages to a driver's open run (created on first use).
 * Packages already in another driver's run are moved only with a reason.
 * Ineligible packages are skipped with an explanation; nothing partial is hidden.
 */
export async function assignToDriver(actor: Actor, raw: z.input<typeof AssignSchema>): Promise<AssignOutcome> {
  authorize(actor, "dispatch.manage");
  const input = AssignSchema.parse(raw);
  const ids = [...new Set(input.orderIds)].sort();
  const run = async () =>
    db.$transaction(
      async (tx) => {
        const driver = await activeDriver(tx, input.driverId);
        const batch = await openRunFor(tx, actor, driver.id);
        const out: AssignOutcome = { batchId: batch.id, batchCode: batch.code, assigned: 0, reassigned: 0, skipped: [] };

        for (const id of ids) {
          const order = await lockOrder(tx, id);
          if (!order) continue;
          const row = await tx.order.findUniqueOrThrow({ where: { id }, select: { assignedBatchId: true, assignedBatch: { select: { code: true, status: true, assignee: { select: { name: true } } } } } });
          const skip = (reason: string) => out.skipped.push({ trackingCode: order.trackingCode, reason });

          if (row.assignedBatchId === batch.id) { skip(`already in ${batch.code}`); continue; }
          if (order.status !== "IN_WAREHOUSE" || order.custody !== "AT_WAREHOUSE") {
            skip(order.status === "CANCELLED" ? "cancelled — return it to the merchant" : "not in the warehouse ready for dispatch");
            continue;
          }
          if (row.assignedBatchId) {
            if (!input.reassignReason || input.reassignReason.length < 3) {
              skip(`assigned to ${row.assignedBatch?.assignee?.name ?? "another driver"} (${row.assignedBatch?.code}) — give a reason to reassign`);
              continue;
            }
            const from = row.assignedBatch!;
            await tx.batchItem.deleteMany({ where: { batchId: row.assignedBatchId, orderId: id, result: "PENDING" } });
            await tx.orderEvent.create({
              data: { orderId: id, type: "REASSIGNED", dimension: "dispatch", note: `Moved from ${from.code} (${from.assignee?.name ?? "—"}) to ${batch.code} (${driver.name}): ${input.reassignReason}`, actorId: actor.id, batchId: batch.id },
            });
            await audit({ actorId: actor.id, action: "dispatch.reassign", entityType: "Order", entityId: id, before: { batch: from.code }, after: { batch: batch.code, driverId: driver.id, reason: input.reassignReason } }, tx);
            out.reassigned++;
          } else {
            await tx.orderEvent.create({ data: { orderId: id, type: "ASSIGNED", dimension: "dispatch", note: `Assigned to ${driver.name} in ${batch.code}`, actorId: actor.id, batchId: batch.id } });
            out.assigned++;
          }
          await tx.batchItem.upsert({
            where: { batchId_orderId: { batchId: batch.id, orderId: id } },
            create: { batchId: batch.id, orderId: id, expected: true },
            update: { result: "PENDING", expected: true, scannedAt: null, scannedById: null },
          });
          await tx.order.update({ where: { id }, data: { assignedBatchId: batch.id, version: { increment: 1 } } });
        }
        await audit({ actorId: actor.id, action: "dispatch.assign", entityType: "Batch", entityId: batch.id, after: { driverId: driver.id, assigned: out.assigned, reassigned: out.reassigned, skipped: out.skipped.length } }, tx);
        return out;
      },
      { timeout: 60_000 },
    );
  try {
    return await run();
  } catch (e) {
    // Two assignments raced to open the same driver's first run: the loser retries and joins it.
    if (typeof e === "object" && e && "code" in e && e.code === "P2002") return run();
    throw e;
  }
}

export const UnassignSchema = z.object({
  orderIds: z.array(z.string().min(1)).min(1).max(500),
  reason: z.string().trim().min(3, "Give a reason").max(300),
});

/** Takes packages that were not loaded yet out of their run; they stay in the warehouse. */
export async function unassignOrders(actor: Actor, raw: z.input<typeof UnassignSchema>) {
  authorize(actor, "dispatch.manage");
  const input = UnassignSchema.parse(raw);
  return db.$transaction(async (tx) => {
    let removed = 0;
    const skipped: { trackingCode: string; reason: string }[] = [];
    for (const id of [...new Set(input.orderIds)].sort()) {
      const order = await lockOrder(tx, id);
      if (!order) continue;
      const row = await tx.order.findUniqueOrThrow({ where: { id }, select: { assignedBatchId: true, assignedBatch: { select: { code: true } } } });
      if (!row.assignedBatchId) { skipped.push({ trackingCode: order.trackingCode, reason: "not assigned" }); continue; }
      if (order.custody !== "AT_WAREHOUSE") { skipped.push({ trackingCode: order.trackingCode, reason: "already loaded — scan it back at the warehouse first" }); continue; }
      await tx.batchItem.deleteMany({ where: { batchId: row.assignedBatchId, orderId: id, result: "PENDING" } });
      await tx.order.update({ where: { id }, data: { assignedBatchId: null, version: { increment: 1 } } });
      await tx.orderEvent.create({ data: { orderId: id, type: "UNASSIGNED", dimension: "dispatch", note: `Removed from ${row.assignedBatch?.code}: ${input.reason}`, actorId: actor.id, batchId: row.assignedBatchId } });
      await audit({ actorId: actor.id, action: "dispatch.unassign", entityType: "Order", entityId: id, before: { batch: row.assignedBatch?.code }, after: { reason: input.reason } }, tx);
      removed++;
    }
    return { removed, skipped };
  });
}

/**
 * Closes a dispatch run after loading. Assigned packages that were not loaded
 * stay in the warehouse (custody unchanged), are marked "not loaded" on the run
 * and become free to assign again. A run where nothing was loaded is CANCELLED.
 */
export async function closeDispatchRun(actor: Actor, batchId: string, note?: string) {
  authorize(actor, "dispatch.manage");
  return db.$transaction(
    async (tx) => {
      const [b] = await tx.$queryRaw<{ id: string; code: string; type: string; status: string }[]>`
        SELECT id, code, type, status FROM batches WHERE id = ${batchId} FOR UPDATE`;
      if (!b || b.type !== "DISPATCH") throw new BatchError("Dispatch run not found");
      if (b.status !== "OPEN") throw new BatchError(`Run ${b.code} is already ${b.status.toLowerCase()}`);
      const pending = await tx.batchItem.findMany({ where: { batchId, result: "PENDING" }, select: { orderId: true }, orderBy: { orderId: "asc" } });
      const loaded = await tx.batchItem.count({ where: { batchId, result: { in: ["SCANNED", "UNEXPECTED"] } } });
      if (pending.length > 0 && (!note || note.trim().length < 3)) throw new BatchError(`${pending.length} assigned package(s) were not loaded — enter a note to confirm`);

      for (const p of pending) {
        await lockOrder(tx, p.orderId);
        await tx.orderEvent.create({ data: { orderId: p.orderId, type: "NOT_LOADED", dimension: "dispatch", note: `Not loaded in ${b.code} — stays in the warehouse`, actorId: actor.id, batchId } });
      }
      await tx.batchItem.updateMany({ where: { batchId, result: "PENDING" }, data: { result: "MISSING" } });
      // Every package of this run is now either with the driver or back in the pool.
      await tx.order.updateMany({ where: { assignedBatchId: batchId }, data: { assignedBatchId: null } });
      const status = loaded === 0 ? "CANCELLED" : "CLOSED";
      await tx.batch.update({ where: { id: batchId }, data: { status, closedAt: new Date(), closedById: actor.id, closeNote: note?.trim() || null } });
      await audit({ actorId: actor.id, action: "batch.dispatch.close", entityType: "Batch", entityId: batchId, after: { code: b.code, status, loaded, notLoaded: pending.length, note: note ?? null } }, tx);
      return { status, loaded, notLoaded: pending.length };
    },
    { timeout: 30_000 },
  );
}
