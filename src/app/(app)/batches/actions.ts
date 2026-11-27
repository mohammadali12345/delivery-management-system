"use server";
// Server actions for batches (pickup, warehouse receipt, dispatch, return
// check-in, merchant handover), recorded scans, delivery outcomes and cancellations.
// Authorisation is enforced inside the services; these only translate errors.
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { InvalidTransitionError } from "@/domain/state/machine";
import { ForbiddenError, getActor, UnauthenticatedError } from "@/server/auth/guard";
import { db } from "@/server/db";
import { assignToDriver, closeDispatchRun, unassignOrders } from "@/server/modules/dispatch/service";
import { cancelOrder, correctDelivery, DeliveryError, recordOutcome, rejectCancelRequest, type OutcomeInput } from "@/server/modules/delivery/service";
import { markFound, markLost, MissingError } from "@/server/modules/missing/service";
import { closeMerchantReturn, closeReturnReceipt, createMerchantReturn, createReturnReceipt } from "@/server/modules/returns/service";
import { recordScan, ScanError, type ScanRequest, type ScanResponse } from "@/server/modules/scanning/engine";
import { SIMULATED_SCAN_DEVICE } from "@/domain/scan-simulation";
import { scanSimulationEnabled } from "@/server/scan-simulation";
import {
  BatchError,
  closePickupBatch,
  closeReceipt,
  createPickupBatch,
  createReceipt,
  refreshPickupExpected,
} from "@/server/modules/batches/service";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string; existingId?: string };

async function run<T>(fn: (actor: NonNullable<Awaited<ReturnType<typeof getActor>>>) => Promise<T>): Promise<ActionResult<T>> {
  const actor = await getActor();
  if (!actor) return { ok: false, error: "Your session has expired — sign in again" };
  try {
    return { ok: true, data: await fn(actor) };
  } catch (e) {
    if (e instanceof ForbiddenError || e instanceof UnauthenticatedError) return { ok: false, error: "You are not allowed to do this" };
    if (e instanceof BatchError) return { ok: false, error: e.message, existingId: e.existingId };
    if (e instanceof ScanError || e instanceof DeliveryError || e instanceof MissingError) return { ok: false, error: e.message };
    if (e instanceof InvalidTransitionError) return { ok: false, error: "This change is not allowed in the order's current state" };
    if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input" };
    throw e;
  }
}

export async function scanAction(input: ScanRequest): Promise<ActionResult<ScanResponse>> {
  // Simulated scans ("Skip scan") are refused by the server outside local demo mode.
  if (input.device === SIMULATED_SCAN_DEVICE && !scanSimulationEnabled()) return { ok: false, error: "Simulated scans are only available in local demo mode" };
  return run((actor) => recordScan(actor, input));
}

export async function createPickupAction(input: { merchantId: string; assigneeId: string; notes?: string }) {
  const r = await run((actor) => createPickupBatch(actor, input));
  if (r.ok) revalidatePath("/pickup");
  return r;
}

export async function refreshPickupAction(batchId: string) {
  const r = await run((actor) => refreshPickupExpected(actor, batchId));
  if (r.ok) revalidatePath(`/pickup/${batchId}`);
  return r;
}


export async function createReceiptAction(pickupBatchIds: string[]) {
  const r = await run((actor) => createReceipt(actor, { pickupBatchIds }));
  if (r.ok) revalidatePath("/warehouse");
  return r;
}

/** Review & close for any batch type. */
export async function closeBatchAction(batchId: string, note: string, opts: { keepWithDriver?: boolean } = {}) {
  const r = await run(async (actor) => {
    const b = await db.batch.findUnique({ where: { id: batchId }, select: { type: true } });
    if (!b) throw new BatchError("Batch not found");
    switch (b.type) {
      case "PICKUP": return closePickupBatch(actor, batchId, { note });
      case "WAREHOUSE_RECEIPT": return closeReceipt(actor, batchId, { note });
      case "DISPATCH": return closeDispatchRun(actor, batchId, note);
      case "RETURN_RECEIPT": return closeReturnReceipt(actor, batchId, { note, keepWithDriver: opts.keepWithDriver });
      case "MERCHANT_RETURN": return closeMerchantReturn(actor, batchId, note);
    }
  });
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function assignAction(input: { driverId: string; orderIds: string[]; reassignReason?: string }) {
  const r = await run((actor) => assignToDriver(actor, input));
  if (r.ok) revalidatePath("/dispatch");
  return r;
}

export async function unassignAction(input: { orderIds: string[]; reason: string }) {
  const r = await run((actor) => unassignOrders(actor, input));
  if (r.ok) revalidatePath("/dispatch", "layout");
  return r;
}

export async function createReturnReceiptAction(driverId: string) {
  const r = await run((actor) => createReturnReceipt(actor, { driverId }));
  if (r.ok) revalidatePath("/returns");
  return r;
}

export async function createMerchantReturnAction(input: { merchantId: string; assigneeId: string }) {
  const r = await run((actor) => createMerchantReturn(actor, input));
  if (r.ok) revalidatePath("/returns");
  return r;
}

export async function deliveryOutcomeAction(input: OutcomeInput) {
  const r = await run((actor) => recordOutcome(actor, input));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function cancelOrderAction(orderId: string, reason: string) {
  const r = await run((actor) => cancelOrder(actor, { orderId, reason }));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function rejectCancelRequestAction(orderId: string, reason: string) {
  const r = await run((actor) => rejectCancelRequest(actor, { orderId, reason }));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function markFoundAction(orderId: string, reason: string) {
  const r = await run((actor) => markFound(actor, { orderId, reason }));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function markLostAction(orderId: string, reason: string) {
  const r = await run((actor) => markLost(actor, { orderId, reason }));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function correctDeliveryAction(orderId: string, reason: string) {
  const r = await run((actor) => correctDelivery(actor, { orderId, reason }));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}
