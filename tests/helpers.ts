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
