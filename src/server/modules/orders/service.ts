import "server-only";
import { InvalidAmountError, Money } from "@/domain/money";
import { InvalidPhoneError, normalizePhone } from "@/domain/phone";
import { resolveFee } from "@/domain/fees";
import { hasPermission } from "@/domain/permissions";
import { authorize, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { CreateOrderSchema, type CreateOrderInput } from "./schemas";

export type FieldErrors = Partial<Record<keyof CreateOrderInput | "form", string>>;
export type ServiceResult<T> = { ok: true; data: T } | { ok: false; errors: FieldErrors };

export async function nextTrackingCode() {
  const [row] = await db.$queryRaw<{ n: bigint }[]>`SELECT nextval('order_tracking_seq') AS n`;
  return `DL-${String(row!.n).padStart(6, "0")}`;
}

export async function activeFeeRules() {
  const now = new Date();
  return db.feeRule.findMany({
    where: { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] },
  });
}

export async function previewFee(actor: Actor, p: { merchantId: string; zoneId: string; currency: "USD" | "LBP" }) {
  authorize(actor, "orders.create");
  if (!p.merchantId || !p.zoneId) return null;
  return resolveFee(await activeFeeRules(), p);
}

export async function barcodeStatus(actor: Actor, merchantId: string, barcode: string) {
  authorize(actor, "orders.create");
  const code = barcode.trim();
  if (!code) return { takenHere: false, elsewhere: 0 };
  const matches = await db.order.findMany({ where: { barcode: code }, select: { merchantId: true, trackingCode: true } });
  const here = matches.find((m) => m.merchantId === merchantId);
  return { takenHere: !!here, existingTracking: here?.trackingCode, elsewhere: matches.filter((m) => m.merchantId !== merchantId).length };
}

export async function createOrder(actor: Actor, raw: unknown): Promise<ServiceResult<{ id: string; trackingCode: string }>> {
  authorize(actor, "orders.create");
  const parsed = CreateOrderSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: FieldErrors = {};
    for (const issue of parsed.error.issues) errors[issue.path[0] as keyof FieldErrors] ??= issue.message;
    return { ok: false, errors };
  }
  const input = parsed.data;
  const errors: FieldErrors = {};

  let phone: string, phoneAlt: string | undefined;
  try {
    phone = normalizePhone(input.phone).e164;
  } catch (e) {
    if (!(e instanceof InvalidPhoneError)) throw e;
    errors.phone = "Not a valid phone number (e.g. 03 123 456 or +961 70 123 456)";
    phone = "";
  }
  if (input.phoneAlt) {
    try {
      phoneAlt = normalizePhone(input.phoneAlt).e164;
    } catch {
      errors.phoneAlt = "Not a valid phone number";
    }
  }

  let cod: Money | null = null;
  try {
    cod = Money.parse(input.codAmount, input.currency);
  } catch (e) {
    if (!(e instanceof InvalidAmountError)) throw e;
    errors.codAmount = e.message;
  }

  let feeOverride: Money | null = null;
  if (input.feeOverride) {
    if (!hasPermission(actor.role, "orders.edit_financial")) {
      errors.feeOverride = "You are not allowed to override delivery fees";
    } else {
      try {
        feeOverride = Money.parse(input.feeOverride, input.currency);
      } catch (e) {
        if (!(e instanceof InvalidAmountError)) throw e;
        errors.feeOverride = e.message;
      }
    }
  }

  const [merchant, zone] = await Promise.all([
    db.merchant.findUnique({ where: { id: input.merchantId }, select: { id: true, status: true } }),
    db.zone.findUnique({ where: { id: input.zoneId }, select: { id: true, isActive: true } }),
  ]);
  if (!merchant || merchant.status !== "ACTIVE") errors.merchantId = "Merchant not found or not active";
  if (!zone || !zone.isActive) errors.zoneId = "Area not found";

  const fee = resolveFee(await activeFeeRules(), {
    merchantId: input.merchantId,
    zoneId: input.zoneId,
    currency: input.currency,
    override: feeOverride?.toStorage() ?? null,
  });
  if (!fee && !errors.feeOverride) {
    errors.feeOverride = `No delivery-fee rule exists for ${input.currency}. An administrator must configure one or enter a fee.`;
  }

  if (!errors.barcode && merchant) {
    const dup = await db.order.findUnique({ where: { merchantId_barcode: { merchantId: input.merchantId, barcode: input.barcode } }, select: { trackingCode: true } });
    if (dup) errors.barcode = `Barcode already registered for this merchant (${dup.trackingCode})`;
  }

  if (Object.keys(errors).length > 0 || !cod || !fee) return { ok: false, errors };

  const trackingCode = await nextTrackingCode();
  try {
    const order = await db.$transaction(async (tx) => {
      const o = await tx.order.create({
        data: {
          trackingCode,
          merchantId: input.merchantId,
          barcode: input.barcode,
          externalRef: input.externalRef,
          customerName: input.customerName,
          phone,
          phoneAlt,
          address: input.address,
          zoneId: input.zoneId,
          city: input.city,
          notes: input.notes,
          codAmount: cod.toStorage(),
          currency: input.currency,
          deliveryFee: Money.of(fee.amount, input.currency).toStorage(),
          feeRuleId: fee.ruleId,
          feeSource: fee.source,
          source: "STAFF",
          createdById: actor.id,
        },
        select: { id: true, trackingCode: true },
      });
      await tx.orderEvent.create({
        data: { orderId: o.id, type: "CREATED", dimension: "lifecycle", toState: "REGISTERED", actorId: actor.id, note: "Registered by staff" },
      });
      await tx.custodyEvent.create({ data: { orderId: o.id, toCustody: "AT_MERCHANT", actorId: actor.id, reason: "Registered — package at merchant" } });
      await audit({ actorId: actor.id, action: "order.create", entityType: "Order", entityId: o.id, after: { trackingCode, barcode: input.barcode, cod: cod.toStorage(), currency: input.currency, fee: fee.amount, feeSource: fee.source } }, tx);
      return o;
    });
    return { ok: true, data: order };
  } catch (e) {
    if (typeof e === "object" && e && "code" in e && e.code === "P2002") {
      return { ok: false, errors: { barcode: "Barcode already registered for this merchant" } };
    }
    throw e;
  }
}
