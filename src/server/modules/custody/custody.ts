// The only code path that changes an order's physical custody. Each move writes a
// CustodyEvent (who held it before, who holds it now, why, which scan) and an
// OrderEvent for the timeline. The database trigger `orders_custody_guard`
// independently refuses any custody change that skips this function.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { Custody, MerchantFinStatus, OrderStatus } from "@/generated/prisma/enums";
import { custody as custodyMachine } from "@/domain/state/order-states";
import type { DbTx } from "@/server/db";

export type LockedOrder = {
  id: string;
  trackingCode: string;
  merchantId: string;
  status: OrderStatus;
  custody: Custody;
  custodyHolderId: string | null;
  merchantFinStatus: MerchantFinStatus;
};

/** Locks the order row for the rest of the transaction and returns its current state. */
export async function lockOrder(tx: DbTx, orderId: string): Promise<LockedOrder | null> {
  const rows = await tx.$queryRaw<LockedOrder[]>`
    SELECT id, "trackingCode", "merchantId", status, custody, "custodyHolderId", "merchantFinStatus"
      FROM orders WHERE id = ${orderId} FOR UPDATE`;
  return rows[0] ?? null;
}

export async function moveCustody(
  tx: DbTx,
  order: LockedOrder,
  move: {
    to: Custody;
    toHolderId: string | null;
    actorId: string;
    reason: string;
    batchId?: string;
    scanEventId?: string;
    eventType: string;
    /** Other order fields that change in the same step (lifecycle, timestamps…). */
    data?: Prisma.OrderUncheckedUpdateInput;
    payload?: Prisma.InputJsonValue;
  },
) {
  if (move.to !== order.custody) custodyMachine.assert(order.custody, move.to);
  await tx.custodyEvent.create({
    data: {
      orderId: order.id,
      fromCustody: order.custody,
      toCustody: move.to,
      fromHolderId: order.custodyHolderId,
      toHolderId: move.toHolderId,
      actorId: move.actorId,
      batchId: move.batchId,
      scanEventId: move.scanEventId,
      reason: move.reason,
    },
  });
  await tx.order.update({
    where: { id: order.id },
    data: { ...move.data, custody: move.to, custodyHolderId: move.toHolderId, version: { increment: 1 } },
  });
  await tx.orderEvent.create({
    data: {
      orderId: order.id,
      type: move.eventType,
      dimension: "custody",
      fromState: order.custody,
      toState: move.to,
      note: move.reason,
      actorId: move.actorId,
      batchId: move.batchId,
      payload: move.payload,
    },
  });
}
