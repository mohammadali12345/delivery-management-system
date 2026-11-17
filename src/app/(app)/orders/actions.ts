"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/server/auth/guard";
import { lookupBarcode } from "@/server/modules/orders/queries";
import { barcodeStatus, createOrder, previewFee } from "@/server/modules/orders/service";
import { editOrder, validateOrder, voidOrders } from "@/server/modules/orders/edit";
import { ORDER_STATUS_LABEL } from "@/lib/labels";

export async function createOrderAction(input: Record<string, string>) {
  const actor = await getActor();
  const result = await createOrder(actor!, input);
  if (result.ok) revalidatePath("/orders");
  return result;
}

export async function previewFeeAction(p: { merchantId: string; zoneId: string; currency: "USD" | "LBP" }) {
  return previewFee((await getActor())!, p);
}

export async function barcodeStatusAction(merchantId: string, barcode: string) {
  return barcodeStatus((await getActor())!, merchantId, barcode);
}

/**
 * Read-only barcode lookup used by the preview scan stations. It never changes
 * custody or records a scan — that is the scan engine (modules/scanning).
 */
export async function lookupAction(code: string) {
  const actor = await getActor();
  if (!actor) return { status: "error" as const, title: "Session expired — sign in again" };
  const matches = await lookupBarcode(actor, code);
  if (matches.length === 0) return { status: "error" as const, title: "Unknown barcode", detail: "No registered order matches this code" };
  if (matches.length > 1) {
    return { status: "warn" as const, title: `${matches.length} orders share this barcode`, detail: matches.map((m) => `${m.trackingCode} · ${m.merchant.name}`).join(", ") };
  }
  const o = matches[0]!;
  return {
    status: "ok" as const,
    title: `${o.trackingCode} · ${o.customerName}`,
    detail: `${o.merchant.name} → ${o.zone.name} · ${ORDER_STATUS_LABEL[o.status]}`,
    href: `/orders/${o.id}`,
  };
}

export async function editOrderAction(id: string, input: Record<string, string>) {
  const actor = await getActor();
  if (!actor) return { ok: false as const, errors: { form: "Your session has expired — sign in again" } };
  const r = await editOrder(actor, id, input);
  if (r.ok) revalidatePath(`/orders/${id}`);
  return r;
}

export async function voidOrdersAction(ids: string[], reason: string) {
  const actor = await getActor();
  if (!actor) return { ok: false as const, error: "Your session has expired — sign in again" };
  const r = await voidOrders(actor, ids, reason);
  revalidatePath("/orders");
  return r;
}

export async function validateOrderAction(id: string, accept: boolean, reason?: string) {
  const actor = await getActor();
  if (!actor) return { ok: false as const, error: "Your session has expired — sign in again" };
  const r = await validateOrder(actor, id, accept, reason);
  if (r.ok) revalidatePath(`/orders/${id}`);
  return r;
}
