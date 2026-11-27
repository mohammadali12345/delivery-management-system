// Where an order stands for one driver, derived only from existing state (no new status):
//
//   Assigned            in the warehouse, in the driver's open dispatch run, not loaded yet
//   Received by driver  loaded with a scan, the run is still open (driver at the warehouse)
//   Out for delivery    with the driver after the run was closed, or already attempted / postponed
//   Returning           cancelled while the driver still holds it (must come back to the warehouse)
//   Delivered           delivered by this driver
//   Cancelled / failed  cancelled, refused or failed with this driver and no longer in their hands
//
// The loading scan itself sets OUT_FOR_DELIVERY + WITH_DRIVER in one step; closing the run
// clears orders.assignedBatchId. That is what separates "received" from "out for delivery".
// This file is the single classifier; server queries use the matching filters in
// server/modules/drivers/assignments.ts and a test checks the two agree.
import type { Custody, OrderStatus } from "@/generated/prisma/enums";

export const DRIVER_STAGES = ["ASSIGNED", "RECEIVED", "OUT_FOR_DELIVERY", "RETURNING", "DELIVERED", "CANCELLED_FAILED"] as const;
export type DriverStage = (typeof DRIVER_STAGES)[number];
/** Stages where the driver still has work to do (assigned or in hand). */
export const CURRENT_STAGES: readonly DriverStage[] = ["ASSIGNED", "RECEIVED", "OUT_FOR_DELIVERY", "RETURNING"];

export const DRIVER_STAGE_LABEL: Record<DriverStage, string> = {
  ASSIGNED: "Assigned",
  RECEIVED: "Received by driver",
  OUT_FOR_DELIVERY: "Out for delivery",
  RETURNING: "Returning",
  DELIVERED: "Delivered",
  CANCELLED_FAILED: "Cancelled / failed",
};
export const DRIVER_STAGE_HINT: Record<DriverStage, string> = {
  ASSIGNED: "In the warehouse, waiting for the loading scan",
  RECEIVED: "Loaded with a scan, run still open",
  OUT_FOR_DELIVERY: "On the road (run closed, or already attempted)",
  RETURNING: "Cancelled, the driver still holds it",
  DELIVERED: "Delivered by this driver",
  CANCELLED_FAILED: "Cancelled, refused or failed, no longer with the driver",
};
export const DRIVER_STAGE_TONE: Record<DriverStage, "neutral" | "info" | "primary" | "warning" | "success" | "danger"> = {
  ASSIGNED: "warning",
  RECEIVED: "info",
  OUT_FOR_DELIVERY: "primary",
  RETURNING: "danger",
  DELIVERED: "success",
  CANCELLED_FAILED: "neutral",
};

export const IN_HAND_STATUSES = ["OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"] as const satisfies readonly OrderStatus[];

export type StageInput = {
  status: OrderStatus;
  custody: Custody;
  custodyHolderId: string | null;
  driverId: string | null;
  assignedBatchId: string | null;
  /** The open run the order is assigned to, if any. */
  assignedBatch?: { status: string; assigneeId: string | null } | null;
  /** True when this driver recorded a FAILED attempt on the order. */
  failedByDriver?: boolean;
};

export function driverStage(o: StageInput, driverId: string): DriverStage | null {
  if (o.custody === "AT_WAREHOUSE" && o.assignedBatch?.status === "OPEN" && o.assignedBatch.assigneeId === driverId) return "ASSIGNED";
  if (o.custody === "WITH_DRIVER" && o.custodyHolderId === driverId) {
    if (o.status === "CANCELLED") return "RETURNING";
    if (o.status === "OUT_FOR_DELIVERY" && o.assignedBatchId) return "RECEIVED";
    if ((IN_HAND_STATUSES as readonly string[]).includes(o.status)) return "OUT_FOR_DELIVERY";
    return null;
  }
  if (o.driverId !== driverId) return null;
  if (o.status === "DELIVERED") return "DELIVERED";
  if (o.status === "CANCELLED" || o.failedByDriver) return "CANCELLED_FAILED";
  return null;
}
