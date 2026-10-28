// Warehouse receipt scan: an independent verification of what pickup employees
// hand over. Accepted scans move custody → AT_WAREHOUSE, lifecycle
// PICKED_UP → IN_WAREHOUSE, and mark the order ELIGIBLE for a future merchant
// advance. Eligibility only — nothing is calculated, approved or paid here.
import "server-only";
import { lifecycle, merchantFinance } from "@/domain/state/order-states";
import { ORDER_STATUS_LABEL } from "@/lib/labels";
import { formatTime } from "@/lib/utils";
import { lockOrder, moveCustody } from "../custody/custody";
import { findByCode, type ScanHandler } from "./types";

export const receiptHandler: ScanHandler = {
  permission: "warehouse.scan",
  async decide(tx, { batch, code, actor }) {
    const matches = await findByCode(tx, code);
    if (matches.length === 0) {
      return { result: "UNKNOWN", message: "Not registered — place it on the exceptions shelf" };
    }

    // Prefer orders this receipt expects; a barcode shared by two merchants is only
    // resolved when exactly one of them is expected here.
    let candidates = matches;
    if (matches.length > 1) {
      const expected = await tx.batchItem.findMany({
        where: { batchId: batch.id, expected: true, orderId: { in: matches.map((m) => m.id) } },
        select: { orderId: true },
      });
      candidates = matches.filter((m) => expected.some((e) => e.orderId === m.id));
      if (candidates.length !== 1) {
        const names = [...new Set(matches.map((m) => m.merchant.name))].join(", ");
        return { result: "AMBIGUOUS", message: `Barcode used by several orders (${names}) — scan the internal tracking label` };
      }
    }

    const order = await lockOrder(tx, candidates[0]!.id);
    if (!order) return { result: "UNKNOWN", message: "Order no longer exists" };
    const item = await tx.batchItem.findUnique({ where: { batchId_orderId: { batchId: batch.id, orderId: order.id } } });

    if (item && (item.result === "SCANNED" || item.result === "UNEXPECTED")) {
      return { result: "DUPLICATE", orderId: order.id, message: `Already received in this receipt at ${formatTime(item.scannedAt!)}` };
    }
    if (order.custody === "AT_WAREHOUSE") {
      return { result: "INVALID_STATE", orderId: order.id, message: "Already in the warehouse (received in another receipt)" };
    }
    if (order.custody === "AT_MERCHANT") {
      return { result: "INVALID_STATE", orderId: order.id, message: "No pickup scan recorded — it must be collected in a pickup batch first" };
    }
    const receivable = order.status === "PICKED_UP" && (order.custody === "WITH_PICKUP_AGENT" || order.custody === "MISSING");
    if (!receivable) {
      return { result: "INVALID_STATE", orderId: order.id, message: `Order is ${ORDER_STATUS_LABEL[order.status].toLowerCase()} — not receivable here` };
    }

    const expected = item?.expected === true;
    const found = order.custody === "MISSING";
    const now = new Date();
    return {
      result: expected ? "OK" : "NOT_EXPECTED",
      orderId: order.id,
      message: found ? "Received — this package was marked missing and is now found" : expected ? "Received" : "Received — not part of the selected pickup batches",
      apply: async (tx, scanEventId) => {
        if (item) {
          await tx.batchItem.update({ where: { id: item.id }, data: { result: "SCANNED", scannedAt: now, scannedById: actor.id } });
        } else {
          await tx.batchItem.create({ data: { batchId: batch.id, orderId: order.id, expected: false, result: "UNEXPECTED", scannedAt: now, scannedById: actor.id } });
        }
        lifecycle.assert(order.status, "IN_WAREHOUSE");
        const eligible = order.merchantFinStatus === "NOT_ELIGIBLE";
        if (eligible) merchantFinance.assert(order.merchantFinStatus, "ELIGIBLE");
        await moveCustody(tx, order, {
          to: "AT_WAREHOUSE",
          toHolderId: null,
          actorId: actor.id,
          batchId: batch.id,
          scanEventId,
          eventType: found ? "FOUND" : "RECEIVED",
          reason: `${found ? "Found and received" : "Received and verified"} at warehouse · ${batch.code}`,
          data: { status: "IN_WAREHOUSE", receivedAt: now, ...(eligible ? { merchantFinStatus: "ELIGIBLE" as const } : {}) },
        });
      },
    };
  },
};
