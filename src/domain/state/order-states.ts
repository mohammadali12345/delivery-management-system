// The three independent order state machines. See docs/BUSINESS_RULES.md §2.
import type {
  CodStatus,
  Custody,
  MerchantFinStatus,
  OrderStatus,
  ReturnStage,
} from "@/generated/prisma/enums";
import { defineMachine } from "./machine";

export const lifecycle = defineMachine<OrderStatus>("lifecycle", {
  PENDING_VALIDATION: ["REGISTERED", "REJECTED"],
  REJECTED: [],
  REGISTERED: ["PICKED_UP", "VOIDED", "CANCELLED"],
  VOIDED: [],
  // → LOST: only for a package whose custody is MISSING, by a supervisor (see missing/service.ts).
  PICKED_UP: ["IN_WAREHOUSE", "CANCELLED", "LOST"],
  IN_WAREHOUSE: ["OUT_FOR_DELIVERY", "CANCELLED", "LOST"],
  // → IN_WAREHOUSE: brought back on a return check-in without a recorded outcome.
  OUT_FOR_DELIVERY: ["DELIVERED", "ATTEMPTED", "POSTPONED", "CANCELLED", "IN_WAREHOUSE", "LOST"],
  // ATTEMPTED ↔ POSTPONED: the driver still holds it and the customer sets a new date (or misses it).
  ATTEMPTED: ["OUT_FOR_DELIVERY", "IN_WAREHOUSE", "CANCELLED", "POSTPONED", "LOST"],
  POSTPONED: ["OUT_FOR_DELIVERY", "IN_WAREHOUSE", "CANCELLED", "ATTEMPTED", "LOST"],
  // DELIVERED → OUT_FOR_DELIVERY: supervisor correction of a delivery recorded by mistake (before settlement).
  DELIVERED: ["OUT_FOR_DELIVERY"],
  CANCELLED: ["LOST"],
  LOST: [],
});

export const returnStage = defineMachine<ReturnStage>("returnStage", {
  NONE: ["RETURN_PENDING"],
  RETURN_PENDING: ["RETURNING_TO_WAREHOUSE", "RECEIVED_AT_WAREHOUSE"],
  RETURNING_TO_WAREHOUSE: ["RECEIVED_AT_WAREHOUSE"],
  RECEIVED_AT_WAREHOUSE: ["READY_FOR_MERCHANT"],
  READY_FOR_MERCHANT: ["RETURNED_TO_MERCHANT"],
  RETURNED_TO_MERCHANT: ["CLOSED"],
  CLOSED: [],
});

/** Custody changes only through verified scans / audited supervisor overrides. */
export const custody = defineMachine<Custody>("custody", {
  AT_MERCHANT: ["WITH_PICKUP_AGENT"],
  WITH_PICKUP_AGENT: ["AT_WAREHOUSE", "MISSING", "AT_MERCHANT"],
  AT_WAREHOUSE: ["WITH_DRIVER", "RETURNED_TO_MERCHANT", "MISSING"],
  WITH_DRIVER: ["DELIVERED_TO_RECIPIENT", "AT_WAREHOUSE", "MISSING"],
  MISSING: ["AT_WAREHOUSE", "WITH_PICKUP_AGENT", "WITH_DRIVER", "LOST"],
  LOST: [],
  // → WITH_DRIVER: supervisor correction of a delivery recorded by mistake.
  DELIVERED_TO_RECIPIENT: ["WITH_DRIVER"],
  RETURNED_TO_MERCHANT: [],
});

export const merchantFinance = defineMachine<MerchantFinStatus>("merchantFinance", {
  NOT_ELIGIBLE: ["ELIGIBLE"],
  ELIGIBLE: ["IN_ADVANCE_DRAFT", "NOT_ELIGIBLE"],
  IN_ADVANCE_DRAFT: ["ELIGIBLE", "ADVANCE_APPROVED"],
  ADVANCE_APPROVED: ["ADVANCE_PAID", "ADJUSTMENT_PENDING"],
  ADVANCE_PAID: ["ADJUSTMENT_PENDING"],
  ADJUSTMENT_PENDING: ["ADJUSTED"],
  ADJUSTED: [],
});

export const cod = defineMachine<CodStatus>("cod", {
  NOT_COLLECTED: ["HELD_BY_DRIVER", "NOT_APPLICABLE"],
  // → NOT_COLLECTED: a delivery recorded by mistake is corrected before its cash is settled.
  HELD_BY_DRIVER: ["SETTLED", "NOT_COLLECTED"],
  SETTLED: [],
  NOT_APPLICABLE: ["NOT_COLLECTED"],
});

/** Lifecycle statuses where an order is still "in the pipeline" (not final). */
export const OPEN_STATUSES: OrderStatus[] = [
  "PENDING_VALIDATION",
  "REGISTERED",
  "PICKED_UP",
  "IN_WAREHOUSE",
  "OUT_FOR_DELIVERY",
  "ATTEMPTED",
  "POSTPONED",
];

/** Core fields (COD, fee, merchant) may be edited freely only before warehouse receipt. */
export function isCoreEditable(status: OrderStatus): boolean {
  return status === "PENDING_VALIDATION" || status === "REGISTERED";
}

/**
 * Physical custody each lifecycle status may coexist with. Used by integrity
 * checks: e.g. an IN_WAREHOUSE order that is WITH_DRIVER means a missed scan.
 */
export const CUSTODY_FOR_STATUS: Record<OrderStatus, readonly Custody[]> = {
  PENDING_VALIDATION: ["AT_MERCHANT"],
  REJECTED: ["AT_MERCHANT"],
  REGISTERED: ["AT_MERCHANT"],
  VOIDED: ["AT_MERCHANT"],
  PICKED_UP: ["WITH_PICKUP_AGENT", "MISSING"],
  IN_WAREHOUSE: ["AT_WAREHOUSE", "MISSING"],
  OUT_FOR_DELIVERY: ["WITH_DRIVER", "MISSING"],
  ATTEMPTED: ["WITH_DRIVER", "AT_WAREHOUSE", "MISSING"],
  POSTPONED: ["WITH_DRIVER", "AT_WAREHOUSE", "MISSING"],
  DELIVERED: ["DELIVERED_TO_RECIPIENT"],
  CANCELLED: ["AT_MERCHANT", "WITH_PICKUP_AGENT", "AT_WAREHOUSE", "WITH_DRIVER", "RETURNED_TO_MERCHANT", "MISSING"],
  LOST: ["LOST"],
};
