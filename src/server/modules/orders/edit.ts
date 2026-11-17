// Order editing with state-dependent rules (docs/BUSINESS_RULES.md §3.1):
// - Contact & delivery details: editable by orders.edit until the order is final.
// - Merchant, barcode, currency: only before pickup (REGISTERED / PENDING_VALIDATION, at merchant).
// - COD amount & fee: freely before pickup; afterwards only with orders.edit_financial and a
//   reason, and only while no advance has been drafted (later changes need a Phase 5 adjustment).
// Every edit is optimistic-locked on `version`, audited (before/after) and on the timeline.
import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { OrderStatus } from "@/generated/prisma/enums";
import { InvalidAmountError, Money } from "@/domain/money";
import { InvalidPhoneError, normalizePhone } from "@/domain/phone";
import { resolveFee } from "@/domain/fees";
import { hasPermission } from "@/domain/permissions";
import { isCoreEditable, lifecycle } from "@/domain/state/order-states";
import { authorize, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { BARCODE_RE } from "./schemas";
import { activeFeeRules } from "./service";

const FINAL: OrderStatus[] = ["DELIVERED", "CANCELLED", "VOIDED", "REJECTED", "LOST"];
const FIN_OPEN = ["NOT_ELIGIBLE", "ELIGIBLE"] as const;

const opt = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));

export const EditOrderSchema = z.object({
  version: z.coerce.number().int().min(0),
  merchantId: z.string().min(1),
  barcode: z.string().trim().regex(BARCODE_RE, "3–64 characters: letters, digits, - _ . # /"),
  externalRef: opt(64),
  customerName: z.string().trim().min(2, "Enter the recipient's name").max(120),
  phone: z.string().trim().min(1, "Enter a phone number").max(32),
  phoneAlt: opt(32),
  address: z.string().trim().min(4, "Enter the delivery address").max(300),
  zoneId: z.string().min(1, "Choose an area"),
  city: opt(80),
  notes: opt(500),
  codAmount: z.string().trim().min(1, "Enter the COD amount"),
  currency: z.enum(["USD", "LBP"]),
  feeOverride: opt(20),
  reason: opt(300),
});
export type EditOrderInput = z.input<typeof EditOrderSchema>;
export type EditErrors = Partial<Record<keyof EditOrderInput | "form", string>>;
export type EditResult = { ok: true; changed: string[] } | { ok: false; errors: EditErrors };

/** What the current actor may change on this order right now (used by the form too). */
export function editPolicy(actor: Actor, o: { status: OrderStatus; custody: string; merchantFinStatus: string }) {
  const final = FINAL.includes(o.status);
  const beforePickup = isCoreEditable(o.status) && o.custody === "AT_MERCHANT";
  const financial = hasPermission(actor.role, "orders.edit_financial");
  const finOpen = (FIN_OPEN as readonly string[]).includes(o.merchantFinStatus);
  return {
    canEdit: hasPermission(actor.role, "orders.edit") && !final,
    core: beforePickup,
    amounts: !final && (beforePickup || (financial && finOpen)),
    amountsNeedReason: !beforePickup,
    feeOverride: financial && !final && (beforePickup || finOpen),
    lockedReason: final
      ? "This order is final and can no longer be edited."
      : !beforePickup && !finOpen
        ? "An advance is in progress for this order — amount changes need a financial adjustment (Phase 5)."
        : !beforePickup && !financial
          ? "The package has been collected: amounts can only be changed by an operations manager, with a reason."
          : null,
  };
}

export async function editOrder(actor: Actor, id: string, raw: unknown): Promise<EditResult> {
  authorize(actor, "orders.edit");
  const parsed = EditOrderSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: EditErrors = {};
    for (const i of parsed.error.issues) errors[i.path[0] as keyof EditErrors] ??= i.message;
    return { ok: false, errors };
  }
  const input = parsed.data;
  const o = await db.order.findUnique({ where: { id } });
  if (!o) return { ok: false, errors: { form: "Order not found" } };
  const policy = editPolicy(actor, o);
  if (!policy.canEdit) return { ok: false, errors: { form: policy.lockedReason ?? "You cannot edit this order" } };
  if (o.version !== input.version) return { ok: false, errors: { form: "This order was changed by someone else — reload to see the latest version" } };

  const errors: EditErrors = {};
  const data: Prisma.OrderUncheckedUpdateInput = {};
  const before: Record<string, string | null> = {};
  const after: Record<string, string | null> = {};
  const set = (field: string, oldV: string | null, newV: string | null) => {
    if (oldV === newV) return;
    before[field] = oldV;
    after[field] = newV;
    (data as Record<string, unknown>)[field] = newV;
  };

  // Contact & delivery details
  let phone: string | null = null;
  try {
    phone = normalizePhone(input.phone).e164;
  } catch (e) {
    if (!(e instanceof InvalidPhoneError)) throw e;
    errors.phone = "Not a valid phone number";
  }
  let phoneAlt: string | null = null;
  if (input.phoneAlt) {
    try {
      phoneAlt = normalizePhone(input.phoneAlt).e164;
    } catch {
      errors.phoneAlt = "Not a valid phone number";
    }
  }
  const zone = await db.zone.findUnique({ where: { id: input.zoneId }, select: { isActive: true } });
  if (!zone?.isActive && input.zoneId !== o.zoneId) errors.zoneId = "Area not found";
  if (phone) set("phone", o.phone, phone);
  set("phoneAlt", o.phoneAlt, phoneAlt);
  set("customerName", o.customerName, input.customerName);
  set("address", o.address, input.address);
  set("zoneId", o.zoneId, input.zoneId);
  set("city", o.city, input.city);
  set("notes", o.notes, input.notes);
  set("externalRef", o.externalRef, input.externalRef);

  // Identity fields: before pickup only
  const coreChanged = input.merchantId !== o.merchantId || input.barcode !== o.barcode || input.currency !== o.currency;
  if (coreChanged && !policy.core) {
    errors.form = "Merchant, barcode and currency are locked once the package has been collected";
  } else if (coreChanged) {
    if (input.merchantId !== o.merchantId) {
      const m = await db.merchant.findUnique({ where: { id: input.merchantId }, select: { status: true } });
      if (m?.status !== "ACTIVE") errors.merchantId = "Merchant not found or not active";
      const inOpenPickup = await db.batchItem.count({ where: { orderId: o.id, batch: { type: "PICKUP", status: "OPEN" } } });
      if (inOpenPickup) errors.merchantId = "The order is expected in an open pickup batch — the merchant cannot change now";
    }
    const dup = await db.order.findFirst({ where: { merchantId: input.merchantId, barcode: input.barcode, id: { not: o.id } }, select: { trackingCode: true } });
    if (dup) errors.barcode = `Barcode already registered for this merchant (${dup.trackingCode})`;
    set("merchantId", o.merchantId, input.merchantId);
    set("barcode", o.barcode, input.barcode);
    set("currency", o.currency, input.currency);
  }

  // Amounts
  let cod: Money | null = null;
  try {
    cod = Money.parse(input.codAmount, input.currency);
  } catch (e) {
    if (!(e instanceof InvalidAmountError)) throw e;
    errors.codAmount = e.message;
  }
  if (cod && cod.toStorage() !== Money.of(o.codAmount.toString(), o.currency).toStorage()) {
    if (!policy.amounts) errors.codAmount = policy.lockedReason ?? "COD can no longer be changed";
    else set("codAmount", o.codAmount.toFixed(2), cod.toStorage());
  }

  // Fee: re-resolved before pickup when merchant/area/currency change, or overridden explicitly.
  let feeOverride: Money | null = null;
  if (input.feeOverride) {
    if (!policy.feeOverride) errors.feeOverride = "You are not allowed to override the delivery fee now";
    else {
      try {
        feeOverride = Money.parse(input.feeOverride, input.currency);
      } catch (e) {
        if (!(e instanceof InvalidAmountError)) throw e;
        errors.feeOverride = e.message;
      }
    }
  }
  const routingChanged = coreChanged || input.zoneId !== o.zoneId;
  if (feeOverride || (policy.core && routingChanged)) {
    const fee = resolveFee(await activeFeeRules(), { merchantId: input.merchantId, zoneId: input.zoneId, currency: input.currency, override: feeOverride?.toStorage() ?? null });
    if (!fee) errors.feeOverride = `No delivery-fee rule exists for ${input.currency} — enter a fee`;
    else {
      set("deliveryFee", o.deliveryFee.toFixed(2), Money.of(fee.amount, input.currency).toStorage());
      set("feeSource", o.feeSource, fee.source);
      set("feeRuleId", o.feeRuleId, fee.ruleId);
    }
  }

  const financialChange = "codAmount" in after || "deliveryFee" in after;
  if (financialChange && policy.amountsNeedReason && (!input.reason || input.reason.length < 3)) {
    errors.reason = "Explain why the amount changes after collection";
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  const changed = Object.keys(after);
  if (!changed.length) return { ok: true, changed };

  try {
    await db.$transaction(async (tx) => {
      const r = await tx.order.updateMany({ where: { id: o.id, version: o.version }, data: { ...data, version: { increment: 1 } } as Prisma.OrderUncheckedUpdateManyInput });
      if (r.count !== 1) throw new ConflictError();
      await tx.orderEvent.create({
        data: {
          orderId: o.id,
          type: financialChange ? "AMOUNTS_EDITED" : "EDITED",
          dimension: financialChange ? "finance" : "data",
          note: `Edited: ${changed.join(", ")}${input.reason ? ` — ${input.reason}` : ""}`,
          actorId: actor.id,
          payload: { before, after },
        },
      });
      await audit({ actorId: actor.id, action: financialChange ? "order.edit.financial" : "order.edit", entityType: "Order", entityId: o.id, before, after: { ...after, changed, reason: input.reason } }, tx);
    });
  } catch (e) {
    if (e instanceof ConflictError) return { ok: false, errors: { form: "This order was changed by someone else — reload to see the latest version" } };
    if (typeof e === "object" && e && "code" in e && e.code === "P2002") return { ok: false, errors: { barcode: "Barcode already registered for this merchant" } };
    throw e;
  }
  return { ok: true, changed };
}

class ConflictError extends Error {}

/** Voids an order that was never collected. No financial effect exists to undo. */
export async function voidOrders(actor: Actor, ids: string[], reason: string) {
  authorize(actor, "orders.edit");
  const why = reason.trim();
  if (why.length < 3) return { ok: false as const, error: "Enter a reason" };
  const done: string[] = [];
  const skipped: string[] = [];
  for (const id of [...new Set(ids)].slice(0, 200)) {
    const ok = await db.$transaction(async (tx) => {
      const [o] = await tx.$queryRaw<{ id: string; trackingCode: string; status: OrderStatus; custody: string }[]>`
        SELECT id, "trackingCode", status, custody FROM orders WHERE id = ${id} FOR UPDATE`;
      if (!o || o.status !== "REGISTERED" || o.custody !== "AT_MERCHANT") return null;
      lifecycle.assert(o.status, "VOIDED");
      // Drop it from any open pickup list; it was never scanned there.
      await tx.batchItem.deleteMany({ where: { orderId: id, result: "PENDING", batch: { status: "OPEN" } } });
      await tx.order.update({ where: { id }, data: { status: "VOIDED", cancelReason: why, version: { increment: 1 } } });
      await tx.orderEvent.create({ data: { orderId: id, type: "VOIDED", dimension: "lifecycle", fromState: "REGISTERED", toState: "VOIDED", note: why, actorId: actor.id } });
      await audit({ actorId: actor.id, action: "order.void", entityType: "Order", entityId: id, after: { reason: why } }, tx);
      return o.trackingCode;
    });
    if (ok) done.push(ok);
    else skipped.push(id);
  }
  return { ok: true as const, voided: done.length, skipped: skipped.length };
}

/** Accepts or rejects an order submitted for validation (e.g. from the merchant portal). */
export async function validateOrder(actor: Actor, id: string, accept: boolean, reason?: string) {
  authorize(actor, "orders.edit");
  if (!accept && (!reason || reason.trim().length < 3)) return { ok: false as const, error: "Enter a reason for rejecting" };
  const to = accept ? ("REGISTERED" as const) : ("REJECTED" as const);
  return db.$transaction(async (tx) => {
    const [o] = await tx.$queryRaw<{ status: OrderStatus }[]>`SELECT status FROM orders WHERE id = ${id} FOR UPDATE`;
    if (!o || !lifecycle.can(o.status, to)) return { ok: false as const, error: "This order is not waiting for validation" };
    await tx.order.update({ where: { id }, data: { status: to, cancelReason: accept ? null : reason!.trim(), version: { increment: 1 } } });
    await tx.orderEvent.create({ data: { orderId: id, type: accept ? "VALIDATED" : "REJECTED", dimension: "lifecycle", fromState: o.status, toState: to, note: accept ? "Validated by staff" : reason!.trim(), actorId: actor.id } });
    await audit({ actorId: actor.id, action: accept ? "order.validate" : "order.reject", entityType: "Order", entityId: id, after: { reason: reason ?? null } }, tx);
    return { ok: true as const };
  });
}
