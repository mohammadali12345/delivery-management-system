"use server";
// Server actions for merchant advances, adjustments and driver settlements.
// Authorisation and the posting switch are enforced inside the services.
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { InvalidTransitionError } from "@/domain/state/machine";
import { ForbiddenError, getActor, UnauthenticatedError, type Actor } from "@/server/auth/guard";
import { LedgerError } from "@/server/ledger/ledger";
import { approveAdvance, createAdvanceDraft, discardDraft, recordAdvancePayment, removeFromDraft } from "@/server/modules/finance/advances";
import { approveAdjustment, rejectAdjustment, requestAdjustment, type RequestAdjustmentSchema } from "@/server/modules/finance/adjustments";
import { FinanceError } from "@/server/modules/finance/common";
import { recordBalancePayment, type BalancePaymentInput } from "@/server/modules/finance/balances";
import { confirmSettlement, openSettlement, voidSettlement } from "@/server/modules/finance/settlements";
import type { z } from "zod";

export type FinanceResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: (actor: Actor) => Promise<T>, paths: string[] = ["/accounting"]): Promise<FinanceResult<T>> {
  const actor = await getActor();
  if (!actor) return { ok: false, error: "Your session has expired — sign in again" };
  try {
    const data = await fn(actor);
    for (const p of paths) revalidatePath(p, "layout");
    return { ok: true, data };
  } catch (e) {
    if (e instanceof ForbiddenError || e instanceof UnauthenticatedError) return { ok: false, error: e.message.includes("own request") ? "You cannot approve your own request" : "You are not allowed to do this" };
    if (e instanceof FinanceError || e instanceof LedgerError) return { ok: false, error: e.message };
    if (e instanceof InvalidTransitionError) return { ok: false, error: "This change is not allowed in the current state" };
    if (e instanceof ZodError) return { ok: false, error: e.issues[0]?.message ?? "Invalid input" };
    throw e;
  }
}

export async function createDraftAction(merchantId: string, currency: "USD" | "LBP") {
  return run((a) => createAdvanceDraft(a, { merchantId, currency }));
}
export async function removeFromDraftAction(advanceId: string, orderIds: string[], reason: string) {
  return run((a) => removeFromDraft(a, advanceId, { orderIds, reason }));
}
export async function discardDraftAction(advanceId: string, reason: string) {
  return run((a) => discardDraft(a, advanceId, reason));
}
export async function approveAdvanceAction(advanceId: string, offsets: { adjustmentId: string; amount: string }[]) {
  return run((a) => approveAdvance(a, advanceId, { offsets }));
}
export async function recordPaymentAction(advanceId: string, input: { amount: string; method: "CASH" | "WHISH" | "OMT" | "BANK_TRANSFER"; reference?: string; clientPaymentId: string }) {
  return run((a) => recordAdvancePayment(a, advanceId, input));
}
export async function requestAdjustmentAction(input: z.input<typeof RequestAdjustmentSchema>) {
  return run((a) => requestAdjustment(a, input));
}
export async function approveAdjustmentAction(id: string, note: string) {
  return run((a) => approveAdjustment(a, id, note));
}
export async function rejectAdjustmentAction(id: string, note: string) {
  return run((a) => rejectAdjustment(a, id, note));
}
export async function openSettlementAction(driverId: string, currency: "USD" | "LBP") {
  return run((a) => openSettlement(a, { driverId, currency }));
}
export async function confirmSettlementAction(id: string, received: string, note: string) {
  return run((a) => confirmSettlement(a, id, { received, note }));
}
export async function voidSettlementAction(id: string, reason: string) {
  return run((a) => voidSettlement(a, id, reason));
}
export async function recordBalancePaymentAction(input: BalancePaymentInput) {
  return run((a) => recordBalancePayment(a, input), ["/accounting", "/merchants", "/drivers"]);
}
