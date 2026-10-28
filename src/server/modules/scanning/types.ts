// Types and helpers shared by the scan engine and its batch-type handlers.
import "server-only";
import type { BatchType, ScanResult } from "@/generated/prisma/enums";
import type { Permission } from "@/domain/permissions";
import type { Actor } from "@/server/auth/guard";
import type { DbTx } from "@/server/db";

export type BatchCtx = {
  id: string;
  code: string;
  type: BatchType;
  status: "OPEN" | "CLOSED" | "CANCELLED";
  merchantId: string | null;
  assigneeId: string | null;
};

export type Decision = {
  result: ScanResult;
  message: string;
  orderId?: string;
  /** Mutations for accepted scans; runs after the ScanEvent row exists. */
  apply?: (tx: DbTx, scanEventId: string) => Promise<void>;
};

export type ScanHandler = {
  permission: Permission;
  decide(tx: DbTx, ctx: { batch: BatchCtx; code: string; actor: Actor }): Promise<Decision>;
};

/** Orders whose barcode or internal tracking code equals the scanned code. */
export function findByCode(tx: DbTx, code: string, where: { merchantId?: string } = {}) {
  return tx.order.findMany({
    where: { ...where, OR: [{ barcode: code }, { trackingCode: code.toUpperCase() }] },
    select: { id: true, trackingCode: true, merchantId: true, merchant: { select: { name: true } } },
    take: 10,
  });
}
