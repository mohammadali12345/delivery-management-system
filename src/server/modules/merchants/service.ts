import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { normalizePhone, tryNormalizePhone } from "@/domain/phone";
import { authorize, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { toDecimal } from "@/domain/money";

export const MerchantSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,6}$/, "2–6 letters or digits, e.g. CGC"),
  name: z.string().trim().min(2, "Enter the merchant name").max(120),
  contactName: z.string().trim().max(120).optional().transform((v) => v || undefined),
  phone: z.string().trim().refine((v) => tryNormalizePhone(v) !== null, "Not a valid phone number"),
  email: z.union([z.literal(""), z.string().trim().email("Not a valid email")]).optional().transform((v) => v || undefined),
  address: z.string().trim().max(300).optional().transform((v) => v || undefined),
  zoneId: z.string().optional().transform((v) => v || undefined),
  defaultCurrency: z.enum(["USD", "LBP"]),
  status: z.enum(["ACTIVE", "PAUSED", "ARCHIVED"]).default("ACTIVE"),
  notes: z.string().trim().max(1000).optional().transform((v) => v || undefined),
});

export type MerchantErrors = Partial<Record<keyof z.input<typeof MerchantSchema> | "form", string>>;

export async function saveMerchant(actor: Actor, raw: unknown, id?: string) {
  authorize(actor, "merchants.manage");
  const parsed = MerchantSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: MerchantErrors = {};
    for (const i of parsed.error.issues) errors[i.path[0] as keyof MerchantErrors] ??= i.message;
    return { ok: false as const, errors };
  }
  const data = { ...parsed.data, phone: normalizePhone(parsed.data.phone).e164 };
  const clash = await db.merchant.findUnique({ where: { code: data.code }, select: { id: true } });
  if (clash && clash.id !== id) return { ok: false as const, errors: { code: "This code is already used by another merchant" } };

  const before = id ? await db.merchant.findUnique({ where: { id } }) : null;
  if (id && !before) return { ok: false as const, errors: { form: "Merchant not found" } };
  const merchant = id ? await db.merchant.update({ where: { id }, data }) : await db.merchant.create({ data });
  await audit({
    actorId: actor.id,
    action: id ? "merchant.update" : "merchant.create",
    entityType: "Merchant",
    entityId: merchant.id,
    before: (before ?? undefined) as Prisma.InputJsonValue | undefined,
    after: data as Prisma.InputJsonValue,
  });
  return { ok: true as const, data: { id: merchant.id } };
}

export async function listMerchants(actor: Actor, f: { q?: string; status?: string }) {
  authorize(actor, "merchants.view");
  const where: Prisma.MerchantWhereInput = {
    AND: [
      f.q ? { OR: [{ name: { contains: f.q, mode: "insensitive" } }, { code: { contains: f.q, mode: "insensitive" } }, { contactName: { contains: f.q, mode: "insensitive" } }] } : {},
      f.status ? { status: f.status as Prisma.MerchantWhereInput["status"] } : { status: { not: "ARCHIVED" } },
    ],
  };
  const merchants = await db.merchant.findMany({ where, orderBy: { name: "asc" }, include: { zone: { select: { name: true } } } });
  const ids = merchants.map((m) => m.id);
  const since = new Date(Date.now() - 30 * 86400000);
  const [byStatus, recent] = await Promise.all([
    db.order.groupBy({ by: ["merchantId", "status"], where: { merchantId: { in: ids } }, _count: true }),
    db.order.groupBy({ by: ["merchantId"], where: { merchantId: { in: ids }, createdAt: { gte: since } }, _count: true }),
  ]);
  return merchants.map((m) => {
    const s = byStatus.filter((r) => r.merchantId === m.id);
    const count = (st: string[]) => s.filter((r) => st.includes(r.status)).reduce((a, r) => a + r._count, 0);
    const delivered = count(["DELIVERED"]);
    const cancelled = count(["CANCELLED"]);
    return {
      ...m,
      totalOrders: s.reduce((a, r) => a + r._count, 0),
      openOrders: count(["REGISTERED", "PICKED_UP", "IN_WAREHOUSE", "OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"]),
      last30: recent.find((r) => r.merchantId === m.id)?._count ?? 0,
      successRate: delivered + cancelled > 0 ? delivered / (delivered + cancelled) : null,
    };
  });
}

/**
 * Merchant financial overview.
 * Ledger balances are authoritative (empty until Phase 5 posts advances).
 * The operational "eligible" figures are a read-only projection of verified
 * orders — NOT an advance calculation, which awaits OPEN_QUESTIONS #1–#6.
 */
export async function merchantFinancials(actor: Actor | null, merchantId: string) {
  // Finance roles only (accounting.view); Data Entry, Pickup, Warehouse and Driver are refused here,
  // whatever the page does.
  authorize(actor, "accounting.view");
  const [accounts, eligible] = await Promise.all([
    db.account.findMany({ where: { type: "MERCHANT", ownerId: merchantId }, select: { id: true, currency: true } }),
    db.order.groupBy({ by: ["currency"], where: { merchantId, merchantFinStatus: "ELIGIBLE", status: { not: "CANCELLED" } }, _sum: { codAmount: true, deliveryFee: true }, _count: true }),
  ]);
  const balances = await Promise.all(
    accounts.map(async (a) => {
      const agg = await db.ledgerLine.aggregate({ where: { accountId: a.id }, _sum: { amount: true }, _count: true });
      return { currency: a.currency, amount: toDecimal(agg._sum.amount?.toString() ?? "0").negated().toFixed(2), lines: agg._count };
    }),
  );
  return {
    ledgerBalances: balances,
    eligible: eligible.map((e) => ({
      currency: e.currency,
      count: e._count,
      cod: e._sum.codAmount?.toString() ?? "0",
      fees: e._sum.deliveryFee?.toString() ?? "0",
    })),
  };
}
