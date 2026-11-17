// Plain-text labels usable on the server without pulling in icon components.
import type { OrderStatus } from "@/generated/prisma/enums";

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
