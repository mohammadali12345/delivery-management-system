import "server-only";
import { headers } from "next/headers";
import type { Prisma } from "@/generated/prisma/client";
import { db, type DbTx } from "@/server/db";

export async function requestMeta() {
  const h = await headers();
  return {
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null,
    userAgent: h.get("user-agent"),
  };
}

export async function audit(
  entry: {
    actorId: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    before?: Prisma.InputJsonValue;
    after?: Prisma.InputJsonValue;
  },
  tx: DbTx = db,
) {
  const meta = await requestMeta().catch(() => ({ ip: null, userAgent: null }));
  await tx.auditLog.create({ data: { ...entry, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 300) ?? null } });
}
