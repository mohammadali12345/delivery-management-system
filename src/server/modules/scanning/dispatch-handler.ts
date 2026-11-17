// Loading scan: the only step that hands a package to a driver. Accepted scans
// move custody AT_WAREHOUSE → WITH_DRIVER (holder = the run's driver) and
// lifecycle IN_WAREHOUSE → OUT_FOR_DELIVERY. Only packages assigned to this run
// are loaded; anything else is refused with the reason, and nothing moves.
import "server-only";
import { lifecycle } from "@/domain/state/order-states";
import { ORDER_STATUS_LABEL } from "@/lib/labels";
import { formatTime } from "@/lib/utils";
import { lockOrder, moveCustody } from "../custody/custody";
import { findByCode, type ScanHandler } from "./types";

export const dispatchHandler: ScanHandler = {
  permission: "dispatch.manage",
  async decide(tx, { batch, code, actor }) {
    const matches = await findByCode(tx, code);
    if (matches.length === 0) return { result: "UNKNOWN", message: "Not registered — keep it aside and report it" };

    // A barcode shared by several merchants is resolved only through this run's list.
    let candidates = matches;
    if (matches.length > 1) {
      const mine = await tx.batchItem.findMany({ where: { batchId: batch.id, orderId: { in: matches.map((m) => m.id) } }, select: { orderId: true } });
      candidates = matches.filter((m) => mine.some((i) => i.orderId === m.id));
      if (candidates.length !== 1) {
        const names = [...new Set(matches.map((m) => m.merchant.name))].join(", ");
        return { result: "AMBIGUOUS", message: `Barcode used by several orders (${names}) — scan the internal tracking label` };
      }
    }

    const order = await lockOrder(tx, candidates[0]!.id);
    if (!order) return { result: "UNKNOWN", message: "Order no longer exists" };
    const item = await tx.batchItem.findUnique({ where: { batchId_orderId: { batchId: batch.id, orderId: order.id } } });
    if (item?.result === "SCANNED") {
      return { result: "DUPLICATE", orderId: order.id, message: `Already loaded at ${formatTime(item.scannedAt!)}` };
    }

    const row = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
      select: { assignedBatchId: true, assignedBatch: { select: { code: true, assignee: { select: { name: true } } } } },
    });
    if (row.assignedBatchId && row.assignedBatchId !== batch.id) {
      return { result: "WRONG_BATCH", orderId: order.id, message: `Assigned to ${row.assignedBatch?.assignee?.name ?? "another driver"} (${row.assignedBatch?.code}) — do not load` };
    }
    if (order.status === "CANCELLED") return { result: "INVALID_STATE", orderId: order.id, message: "Cancelled — put it on the returns shelf, do not load" };
    if (order.custody !== "AT_WAREHOUSE") {
      return { result: "INVALID_STATE", orderId: order.id, message: order.custody === "WITH_DRIVER" ? "Already with a driver" : `Not verified in the warehouse (${ORDER_STATUS_LABEL[order.status].toLowerCase()})` };
    }
    if (row.assignedBatchId !== batch.id || !item) {
      return { result: "INVALID_STATE", orderId: order.id, message: "Not assigned to this run — assign it from Dispatch first" };
    }
    if (order.status !== "IN_WAREHOUSE") {
      return { result: "INVALID_STATE", orderId: order.id, message: `Order is ${ORDER_STATUS_LABEL[order.status].toLowerCase()} — not ready for dispatch` };
    }

    const driverId = batch.assigneeId!;
    const now = new Date();
    return {
      result: "OK",
      orderId: order.id,
      message: "Loaded",
      apply: async (tx, scanEventId) => {
        await tx.batchItem.update({ where: { id: item.id }, data: { result: "SCANNED", scannedAt: now, scannedById: actor.id } });
        lifecycle.assert(order.status, "OUT_FOR_DELIVERY");
        await moveCustody(tx, order, {
          to: "WITH_DRIVER",
          toHolderId: driverId,
          actorId: actor.id,
          batchId: batch.id,
          scanEventId,
          eventType: "LOADED",
          reason: `Loaded onto driver · ${batch.code}`,
          data: { status: "OUT_FOR_DELIVERY", driverId, dispatchedAt: now, postponedUntil: null },
        });
      },
    };
  },
};
