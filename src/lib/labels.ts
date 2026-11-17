// Plain-text labels usable on the server without pulling in icon components.
import type { AdjustmentStatus, AdvanceStatus, OrderStatus, SettlementStatus } from "@/generated/prisma/enums";

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING_VALIDATION: "Pending validation",
  REJECTED: "Rejected",
  REGISTERED: "Pending pickup",
  VOIDED: "Voided",
  PICKED_UP: "In transit",
  IN_WAREHOUSE: "In warehouse",
  OUT_FOR_DELIVERY: "Out for delivery",
  ATTEMPTED: "Attempted",
  POSTPONED: "Postponed",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  LOST: "Lost",
};

export const BATCH_TYPE_LABEL = {
  PICKUP: "Pickup",
  WAREHOUSE_RECEIPT: "Warehouse receipt",
  DISPATCH: "Dispatch",
  RETURN_RECEIPT: "Return check-in",
  MERCHANT_RETURN: "Merchant handover",
} as const;

/** Where a batch of each type is shown. */
export function batchHref(b: { id: string; type: keyof typeof BATCH_TYPE_LABEL }) {
  if (b.type === "PICKUP") return `/pickup/${b.id}`;
  if (b.type === "WAREHOUSE_RECEIPT") return `/warehouse/receive/${b.id}`;
  if (b.type === "DISPATCH") return `/dispatch/${b.id}`;
  if (b.type === "RETURN_RECEIPT") return `/returns/receive/${b.id}`;
  return `/returns/handover/${b.id}`;
}

type Tone = "neutral" | "warning" | "success" | "info" | "danger";

export const ADVANCE_TONE: Record<AdvanceStatus, Tone> = { DRAFT: "info", APPROVED: "warning", PARTIALLY_PAID: "warning", PAID: "success", VOIDED: "neutral" };
export const SETTLEMENT_TONE: Record<SettlementStatus, Tone> = { OPEN: "info", CONFIRMED: "success", VOIDED: "neutral" };
export const ADJUSTMENT_TONE: Record<AdjustmentStatus, Tone> = {
  PENDING_APPROVAL: "warning", APPROVED: "info", REJECTED: "neutral", PARTIALLY_OFFSET: "info", FULLY_OFFSET: "success", SETTLED_DIRECTLY: "success",
};
export const ADJUSTMENT_TYPE_LABEL = {
  CANCELLATION_REVERSAL: "Cancellation after advance",
  RETURN_FEE: "Return fee",
  COD_DISCREPANCY: "COD discrepancy",
  MANUAL_CHARGE: "Manual charge",
  MANUAL_CREDIT: "Manual credit",
} as const;

/** "PARTIALLY_PAID" → "partially paid". */
export const humanize = (s: string) => s.toLowerCase().replaceAll("_", " ");
