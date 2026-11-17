import "server-only";
import { hasPermission, ROLE_PERMISSIONS } from "@/domain/permissions";
import type { Role } from "@/generated/prisma/enums";
import { db } from "@/server/db";

/** Drivers with the number of undelivered packages they hold, and any open check-in. */
export async function checkInCandidates() {
  const [drivers, held, open] = await Promise.all([
    db.user.findMany({ where: { role: "DRIVER" }, orderBy: [{ isActive: "desc" }, { name: "asc" }], select: { id: true, name: true } }),
    db.order.groupBy({ by: ["custodyHolderId"], where: { custody: "WITH_DRIVER", status: { not: "DELIVERED" } }, _count: true }),
    db.batch.findMany({ where: { type: "RETURN_RECEIPT", status: "OPEN" }, select: { id: true, assigneeId: true } }),
  ]);
  return drivers
    .map((d) => ({ ...d, count: held.find((h) => h.custodyHolderId === d.id)?._count ?? 0, openBatchId: open.find((b) => b.assigneeId === d.id)?.id ?? null }))
    .sort((a, b) => b.count - a.count);
}

/** Merchants with cancelled packages waiting in the warehouse, and any open handover. */
export async function handoverCandidates() {
  const [counts, open] = await Promise.all([
    db.order.groupBy({ by: ["merchantId"], where: { status: "CANCELLED", custody: "AT_WAREHOUSE", returnStage: { in: ["RECEIVED_AT_WAREHOUSE", "READY_FOR_MERCHANT"] } }, _count: true }),
    db.batch.findMany({ where: { type: "MERCHANT_RETURN", status: "OPEN" }, select: { id: true, merchantId: true } }),
  ]);
  const ids = [...new Set([...counts.map((c) => c.merchantId), ...open.map((b) => b.merchantId!)])];
  const merchants = await db.merchant.findMany({ where: { id: { in: ids } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return merchants.map((m) => ({ ...m, count: counts.find((c) => c.merchantId === m.id)?._count ?? 0, openBatchId: open.find((b) => b.merchantId === m.id)?.id ?? null }));
}

/** Active employees who may hand returns over to merchants. */
export async function handoverEmployees() {
  const roles = (Object.keys(ROLE_PERMISSIONS) as Role[]).filter((r) => hasPermission(r, "returns.handover"));
  return db.user.findMany({ where: { role: { in: roles }, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}
