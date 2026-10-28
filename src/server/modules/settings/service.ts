import "server-only";
import { z } from "zod";
import { InvalidAmountError, Money } from "@/domain/money";
import { authorize, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db } from "@/server/db";

/* ─── Company profile ─── */
export const CompanySchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(40).optional().default(""),
  email: z.union([z.literal(""), z.string().trim().email()]).optional().default(""),
  address: z.string().trim().max(300).optional().default(""),
});
export type Company = z.infer<typeof CompanySchema>;
const DEFAULT_COMPANY: Company = { name: "Your delivery company", phone: "", email: "", address: "" };

export async function getCompany(): Promise<Company> {
  const s = await db.setting.findUnique({ where: { key: "company" } });
  const parsed = CompanySchema.safeParse(s?.value);
  return parsed.success ? parsed.data : DEFAULT_COMPANY;
}

export async function saveCompany(actor: Actor, raw: unknown) {
  authorize(actor, "settings.manage");
  const parsed = CompanySchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const before = await getCompany();
  await db.setting.upsert({ where: { key: "company" }, update: { value: parsed.data, updatedBy: actor.id }, create: { key: "company", value: parsed.data, updatedBy: actor.id } });
  await audit({ actorId: actor.id, action: "settings.company", entityType: "Setting", entityId: "company", before, after: parsed.data });
  return { ok: true as const };
}

/* ─── Delivery-fee rules ─── */
export const FeeRuleSchema = z
  .object({
    scope: z.enum(["GLOBAL", "ZONE", "MERCHANT", "MERCHANT_ZONE"]),
    merchantId: z.string().optional().transform((v) => v || null),
    zoneId: z.string().optional().transform((v) => v || null),
    currency: z.enum(["USD", "LBP"]),
    amount: z.string().trim().min(1, "Enter an amount"),
  })
  .refine((r) => (r.scope === "MERCHANT" || r.scope === "MERCHANT_ZONE" ? !!r.merchantId : !r.merchantId), { message: "Choose a merchant for this scope", path: ["merchantId"] })
  .refine((r) => (r.scope === "ZONE" || r.scope === "MERCHANT_ZONE" ? !!r.zoneId : !r.zoneId), { message: "Choose an area for this scope", path: ["zoneId"] });

/**
 * Adds a new fee rule effective now and closes the previous rule for the same
 * target. Existing orders keep the fee snapshotted at creation.
 */
export async function addFeeRule(actor: Actor, raw: unknown) {
  authorize(actor, "fees.manage");
  const parsed = FeeRuleSchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const r = parsed.data;
  let amount: Money;
  try {
    amount = Money.parse(r.amount, r.currency);
  } catch (e) {
    if (e instanceof InvalidAmountError) return { ok: false as const, error: e.message };
    throw e;
  }
  const now = new Date();
  const rule = await db.$transaction(async (tx) => {
    const closed = await tx.feeRule.updateMany({
      where: { scope: r.scope, merchantId: r.merchantId, zoneId: r.zoneId, currency: r.currency, effectiveTo: null },
      data: { effectiveTo: now },
    });
    const created = await tx.feeRule.create({
      data: { scope: r.scope, merchantId: r.merchantId, zoneId: r.zoneId, currency: r.currency, amount: amount.toStorage(), effectiveFrom: now, createdById: actor.id },
    });
    await audit({ actorId: actor.id, action: "fees.rule_added", entityType: "FeeRule", entityId: created.id, after: { ...r, amount: amount.toStorage(), closedPrevious: closed.count } }, tx);
    return created;
  });
  return { ok: true as const, id: rule.id };
}

export async function endFeeRule(actor: Actor, id: string) {
  authorize(actor, "fees.manage");
  const rule = await db.feeRule.findUnique({ where: { id } });
  if (!rule || rule.effectiveTo) return { ok: false as const, error: "Rule not found or already ended" };
  await db.feeRule.update({ where: { id }, data: { effectiveTo: new Date() } });
  await audit({ actorId: actor.id, action: "fees.rule_ended", entityType: "FeeRule", entityId: id });
  return { ok: true as const };
}

export async function listFeeRules() {
  return db.feeRule.findMany({
    orderBy: [{ effectiveTo: { sort: "asc", nulls: "first" } }, { effectiveFrom: "desc" }],
    include: { merchant: { select: { name: true } }, zone: { select: { name: true } }, createdBy: { select: { name: true } }, _count: { select: { orders: true } } },
    take: 200,
  });
}
