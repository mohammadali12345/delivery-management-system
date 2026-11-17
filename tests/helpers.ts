import { randomUUID } from "node:crypto";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/server/db";

/** Empties all tables. Append-only triggers block DELETE, not TRUNCATE (test DB only). */
export async function resetDb() {
  if (!process.env.DATABASE_URL?.includes("_test")) throw new Error("resetDb only runs against the test database");
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const list = tables.map((t) => `"public"."${t.tablename}"`).join(", ");
  if (list) await db.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
}

export async function makeUser(role: Role, merchantId?: string) {
  return db.user.create({
    data: {
      name: `${role} tester`,
      email: `${role.toLowerCase()}-${randomUUID()}@test.local`,
      passwordHash: "x",
      role,
      merchantId: merchantId ?? null,
    },
  });
}

export async function makeMerchant(code = `M${randomUUID().slice(0, 6)}`) {
  return db.merchant.create({ data: { code, name: `Merchant ${code}`, phone: "+9613123456" } });
}

export async function makeZone(name = `Zone ${randomUUID().slice(0, 6)}`) {
  return db.zone.create({ data: { name, nameAr: name, region: "Beirut" } });
}

export type TestActor = {
  id: string; name: string; email: string; role: Role; merchantId: string | null; merchantName: string | null;
};

/** Turns a created user row into the Actor shape services expect. */
export function asActor(u: { id: string; name: string; email: string; role: Role; merchantId: string | null }): TestActor {
  return { id: u.id, name: u.name, email: u.email, role: u.role, merchantId: u.merchantId, merchantName: null };
}

let orderSeq = 0;

/** Registers orders directly with their initial custody event, like createOrder does. */
export async function makeOrders(
  n: number,
  opts: { merchantId: string; zoneId: string; createdById: string; cod?: string; currency?: "USD" | "LBP"; fee?: string; barcode?: (i: number) => string },
) {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const seq = ++orderSeq;
    const o = await db.order.create({
      data: {
        trackingCode: `DL-H${String(seq).padStart(6, "0")}`, merchantId: opts.merchantId,
        barcode: opts.barcode ? opts.barcode(i) : `BC-${opts.merchantId.slice(-5)}-${seq}`,
        customerName: `Recipient ${seq}`, phone: "+9613123456", address: "Bldg 1", zoneId: opts.zoneId,
        codAmount: opts.cod ?? "50.00", currency: opts.currency ?? "USD", deliveryFee: opts.fee ?? "5.00",
        feeSource: "GLOBAL", createdById: opts.createdById,
      },
    });
    await db.custodyEvent.create({ data: { orderId: o.id, toCustody: "AT_MERCHANT", actorId: opts.createdById, reason: "Registered" } });
    ids.push(o.id);
  }
  return db.order.findMany({ where: { id: { in: ids } }, orderBy: { trackingCode: "asc" } });
}
