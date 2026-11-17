// Return scans.
//
// Return check-in (RETURN_RECEIPT): a driver hands back everything not delivered.
// Accepted scans move custody WITH_DRIVER (or MISSING) → AT_WAREHOUSE. Cancelled
// orders become "received at warehouse" on the return track; failed / postponed
// orders go back to IN_WAREHOUSE, ready for a new dispatch.
//
// Merchant handover (MERCHANT_RETURN): cancelled packages handed back to their
// merchant. Accepted scans move custody AT_WAREHOUSE → RETURNED_TO_MERCHANT.
//
// Both are physical movements only. Nothing financial is reversed or posted here.
import "server-only";
import { lifecycle, returnStage } from "@/domain/state/order-states";
import { ORDER_STATUS_LABEL } from "@/lib/labels";
import { formatDateTime, formatTime } from "@/lib/utils";
import { lockOrder, moveCustody } from "../custody/custody";
import { findByCode, type BatchCtx, type ScanHandler } from "./types";
import type { DbTx } from "@/server/db";

/** Resolves a code, preferring orders on this batch's list when the barcode is shared. */
async function resolve(tx: DbTx, batch: BatchCtx, code: string, where: { merchantId?: string } = {}) {
  const matches = await findByCode(tx, code, where);
  if (matches.length <= 1) return { matches, chosen: matches[0] ?? null };
  const listed = await tx.batchItem.findMany({ where: { batchId: batch.id, orderId: { in: matches.map((m) => m.id) } }, select: { orderId: true } });
  const onList = matches.filter((m) => listed.some((l) => l.orderId === m.id));
  return { matches, chosen: onList.length === 1 ? onList[0]! : null };
}

export const returnReceiptHandler: ScanHandler = {
  permission: "returns.scan",
  async decide(tx, { batch, code, actor }) {
    const { matches, chosen } = await resolve(tx, batch, code);
    if (matches.length === 0) return { result: "UNKNOWN", message: "Not registered — place it on the exceptions shelf" };
    if (!chosen) {
      const names = [...new Set(matches.map((m) => m.merchant.name))].join(", ");
      return { result: "AMBIGUOUS", message: `Barcode used by several orders (${names}) — scan the internal tracking label` };
    }
    const order = await lockOrder(tx, chosen.id);
    if (!order) return { result: "UNKNOWN", message: "Order no longer exists" };
    const item = await tx.batchItem.findUnique({ where: { batchId_orderId: { batchId: batch.id, orderId: order.id } } });
    if (item && (item.result === "SCANNED" || item.result === "UNEXPECTED")) {
      return { result: "DUPLICATE", orderId: order.id, message: `Already checked in at ${formatTime(item.scannedAt!)}` };
    }
    if (order.custody === "AT_WAREHOUSE") return { result: "INVALID_STATE", orderId: order.id, message: "Already in the warehouse" };
    if (order.custody === "DELIVERED_TO_RECIPIENT") {
      const o = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { deliveredAt: true, driver: { select: { name: true } } } });
      return { result: "INVALID_STATE", orderId: order.id, message: `Recorded as delivered by ${o.driver?.name ?? "the driver"}${o.deliveredAt ? ` at ${formatDateTime(o.deliveredAt)}` : ""} — report to operations` };
    }
    const fromDriverSide =
      order.custody === "WITH_DRIVER" ||
      (order.custody === "MISSING" && ["OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED", "CANCELLED"].includes(order.status));
    if (!fromDriverSide) {
      return { result: "INVALID_STATE", orderId: order.id, message: `Not out with a driver (${ORDER_STATUS_LABEL[order.status].toLowerCase()}) — use the warehouse receipt instead` };
    }
    const cancelled = order.status === "CANCELLED";
    const row = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { returnStage: true, custodyHolder: { select: { name: true } } } });
    const expected = item?.expected === true;
    const found = order.custody === "MISSING";
    const now = new Date();
    const otherDriver = !expected && order.custodyHolderId && order.custodyHolderId !== batch.assigneeId ? ` — held by ${row.custodyHolder?.name ?? "another driver"}` : "";

    return {
      result: expected ? "OK" : "NOT_EXPECTED",
      orderId: order.id,
      message: `${found ? "Found and checked in" : "Checked in"}${cancelled ? " — return to merchant" : " — back in stock for dispatch"}${otherDriver}`,
      apply: async (tx, scanEventId) => {
        if (item) await tx.batchItem.update({ where: { id: item.id }, data: { result: "SCANNED", scannedAt: now, scannedById: actor.id } });
        else await tx.batchItem.create({ data: { batchId: batch.id, orderId: order.id, expected: false, result: "UNEXPECTED", scannedAt: now, scannedById: actor.id } });

        let data;
        if (cancelled) {
          returnStage.assert(row.returnStage, "RECEIVED_AT_WAREHOUSE");
          data = { returnStage: "RECEIVED_AT_WAREHOUSE" as const, assignedBatchId: null };
        } else {
          lifecycle.assert(order.status, "IN_WAREHOUSE");
          data = { status: "IN_WAREHOUSE" as const, assignedBatchId: null };
        }
        await moveCustody(tx, order, {
          to: "AT_WAREHOUSE",
          toHolderId: null,
          actorId: actor.id,
          batchId: batch.id,
          scanEventId,
          eventType: found ? "FOUND" : cancelled ? "RETURN_RECEIVED" : "CHECKED_IN",
          reason: `${found ? "Found and checked in" : cancelled ? "Return received from driver" : "Brought back undelivered"} · ${batch.code}`,
          data,
        });
      },
    };
  },
};

export const merchantReturnHandler: ScanHandler = {
  permission: "returns.handover",
  async decide(tx, { batch, code, actor }) {
    const { matches, chosen } = await resolve(tx, batch, code, { merchantId: batch.merchantId! });
    if (matches.length === 0) {
      const elsewhere = await findByCode(tx, code);
      if (elsewhere.length) return { result: "WRONG_MERCHANT", message: `Belongs to ${[...new Set(elsewhere.map((m) => m.merchant.name))].join(", ")} — do not hand over` };
      return { result: "UNKNOWN", message: "Not registered" };
    }
    if (!chosen) return { result: "AMBIGUOUS", message: "Several orders of this merchant share this barcode — scan the internal tracking label" };

    const order = await lockOrder(tx, chosen.id);
    if (!order) return { result: "UNKNOWN", message: "Order no longer exists" };
    const item = await tx.batchItem.findUnique({ where: { batchId_orderId: { batchId: batch.id, orderId: order.id } } });
    if (item && (item.result === "SCANNED" || item.result === "UNEXPECTED")) {
      return { result: "DUPLICATE", orderId: order.id, message: `Already handed over at ${formatTime(item.scannedAt!)}` };
    }
    if (order.status !== "CANCELLED") {
      return { result: "INVALID_STATE", orderId: order.id, message: `Not cancelled (${ORDER_STATUS_LABEL[order.status].toLowerCase()}) — must not be returned to the merchant` };
    }
    if (order.custody !== "AT_WAREHOUSE") {
      return { result: "INVALID_STATE", orderId: order.id, message: order.custody === "RETURNED_TO_MERCHANT" ? "Already returned to the merchant" : "Not checked in at the warehouse yet" };
    }
    const row = await tx.order.findUniqueOrThrow({ where: { id: order.id }, select: { returnStage: true } });
    const expected = item?.expected === true;
    const now = new Date();
    return {
      result: expected ? "OK" : "NOT_EXPECTED",
      orderId: order.id,
      message: expected ? "Handed over" : "Handed over — was not on the handover list",
      apply: async (tx, scanEventId) => {
        if (item) await tx.batchItem.update({ where: { id: item.id }, data: { result: "SCANNED", scannedAt: now, scannedById: actor.id } });
        else await tx.batchItem.create({ data: { batchId: batch.id, orderId: order.id, expected: false, result: "UNEXPECTED", scannedAt: now, scannedById: actor.id } });
        if (row.returnStage === "RECEIVED_AT_WAREHOUSE") returnStage.assert("RECEIVED_AT_WAREHOUSE", "READY_FOR_MERCHANT");
        else returnStage.assert(row.returnStage, "RETURNED_TO_MERCHANT");
        await moveCustody(tx, order, {
          to: "RETURNED_TO_MERCHANT",
          toHolderId: null,
          actorId: actor.id,
          batchId: batch.id,
          scanEventId,
          eventType: "RETURNED_TO_MERCHANT",
          reason: `Handed back to merchant · ${batch.code}`,
          data: { returnStage: "RETURNED_TO_MERCHANT", returnedAt: now },
        });
      },
    };
  },
};
