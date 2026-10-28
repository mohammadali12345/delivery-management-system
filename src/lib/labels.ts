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
