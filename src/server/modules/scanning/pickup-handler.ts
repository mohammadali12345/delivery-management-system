// Pickup scan: a pickup employee collects packages at ONE merchant. The code is
// resolved only within that merchant, so a barcode another merchant also uses is
// never silently attached to this batch. Accepted scans move custody
// AT_MERCHANT → WITH_PICKUP_AGENT and lifecycle REGISTERED → PICKED_UP.
// A pickup scan never changes merchant-finance status (BUSINESS_RULES R12).
import "server-only";
import { lifecycle } from "@/domain/state/order-states";
import { ORDER_STATUS_LABEL } from "@/lib/labels";
import { formatTime } from "@/lib/utils";
import { lockOrder, moveCustody } from "../custody/custody";
import { findByCode, type ScanHandler } from "./types";

export const pickupHandler: ScanHandler = {
  permission: "pickup.scan",
  async decide(tx, { batch, code, actor }) {
    const merchantId = batch.merchantId!;
    const mine = await findByCode(tx, code, { merchantId });
    if (mine.length === 0) {
      const elsewhere = await findByCode(tx, code);
      if (elsewhere.length > 0) {
        const names = [...new Set(elsewhere.map((o) => o.merchant.name))].join(", ");
        return { result: "WRONG_MERCHANT", message: `Registered to another merchant (${names}) — do not collect it in this batch` };
      }
      return { result: "UNKNOWN", message: "Not registered — set the package aside and report it to data entry" };
    }
    if (mine.length > 1) {
      return { result: "AMBIGUOUS", message: `Matches ${mine.length} orders — scan the internal tracking label instead` };
    }

    const order = await lockOrder(tx, mine[0]!.id);
    if (!order) return { result: "UNKNOWN", message: "Order no longer exists" };
    const item = await tx.batchItem.findUnique({ where: { batchId_orderId: { batchId: batch.id, orderId: order.id } } });

    if (item && (item.result === "SCANNED" || item.result === "UNEXPECTED")) {
      return { result: "DUPLICATE", orderId: order.id, message: `Already scanned in this batch at ${formatTime(item.scannedAt!)}` };
    }
    if (order.status === "PENDING_VALIDATION") {
      return { result: "INVALID_STATE", orderId: order.id, message: "Awaiting validation — not ready for pickup yet" };
    }
    if (order.custody === "WITH_PICKUP_AGENT") {
      return { result: "INVALID_STATE", orderId: order.id, message: "Already collected in another pickup batch" };
    }
    if (order.status !== "REGISTERED" || order.custody !== "AT_MERCHANT") {
      return { result: "INVALID_STATE", orderId: order.id, message: `Order is ${ORDER_STATUS_LABEL[order.status].toLowerCase()} — it cannot be picked up` };
    }

    const expected = !!item;
    const now = new Date();
    return {
      result: expected ? "OK" : "NOT_EXPECTED",
      orderId: order.id,
      message: expected ? "Collected" : "Collected — it was not on the expected list and has been added",
      apply: async (tx, scanEventId) => {
        if (item) {
          await tx.batchItem.update({ where: { id: item.id }, data: { result: "SCANNED", scannedAt: now, scannedById: actor.id } });
        } else {
          await tx.batchItem.create({ data: { batchId: batch.id, orderId: order.id, expected: false, result: "UNEXPECTED", scannedAt: now, scannedById: actor.id } });
        }
        lifecycle.assert(order.status, "PICKED_UP");
        await moveCustody(tx, order, {
          to: "WITH_PICKUP_AGENT",
          toHolderId: batch.assigneeId,
          actorId: actor.id,
          batchId: batch.id,
          scanEventId,
          eventType: "PICKED_UP",
          reason: `Collected from merchant · ${batch.code}`,
          data: { status: "PICKED_UP", pickupAgentId: batch.assigneeId, pickedUpAt: now },
        });
      },
    };
  },
};
