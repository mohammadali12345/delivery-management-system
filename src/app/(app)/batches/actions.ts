"use server";
// Server actions for pickup batches, warehouse receipts and recorded scans.
// Authorisation is enforced inside the services; these only translate errors.
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { ForbiddenError, getActor, UnauthenticatedError } from "@/server/auth/guard";
import { recordScan, ScanError, type ScanRequest, type ScanResponse } from "@/server/modules/scanning/engine";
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
    if (e instanceof ScanError) return { ok: false, error: e.message };
    if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input" };
    throw e;
  }
}

export async function scanAction(input: ScanRequest): Promise<ActionResult<ScanResponse>> {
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

export async function closePickupAction(batchId: string, note: string) {
  const r = await run((actor) => closePickupBatch(actor, batchId, { note }));
  if (r.ok) revalidatePath("/pickup");
  return r;
}

export async function createReceiptAction(pickupBatchIds: string[]) {
  const r = await run((actor) => createReceipt(actor, { pickupBatchIds }));
  if (r.ok) revalidatePath("/warehouse");
  return r;
}

export async function closeReceiptAction(batchId: string, note: string) {
  const r = await run((actor) => closeReceipt(actor, batchId, { note }));
  if (r.ok) revalidatePath("/warehouse");
  return r;
}
