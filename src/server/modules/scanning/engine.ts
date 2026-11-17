// Shared barcode scanning engine. Every operational scan (pickup, warehouse
// receipt, dispatch loading, return check-in and merchant handover) goes
// through recordScan():
//
//   1. Authorise the actor for this batch type (and, for pickup staff, this batch).
//   2. Replay: a clientScanId already seen returns the stored result unchanged, so
//      a retried request can never move a package twice.
//   3. In one transaction: share-lock the batch (a concurrent close waits), let the
//      batch-type handler resolve the code and FOR UPDATE-lock the order, record
//      the ScanEvent (always, including failures), then apply the custody move.
//
// Concurrent scans of the same package serialise on the order row lock; the one
// that runs second sees the first one's result and is recorded as a DUPLICATE.
import "server-only";
import { z } from "zod";
import type { BatchType, ScanResult } from "@/generated/prisma/enums";
import type { Permission } from "@/domain/permissions";
import { SCAN_RESULT_META } from "@/domain/scan-results";
import { authorize, ForbiddenError, type Actor } from "@/server/auth/guard";
import { db } from "@/server/db";
import { batchProgress, type BatchProgress } from "../batches/queries";
import { pickupHandler } from "./pickup-handler";
import type { BatchCtx, ScanHandler } from "./types";
import { receiptHandler } from "./receipt-handler";
import { dispatchHandler } from "./dispatch-handler";
import { merchantReturnHandler, returnReceiptHandler } from "./return-handlers";

export const ScanRequestSchema = z.object({
  batchId: z.string().min(1).max(64),
  code: z.string().trim().min(1, "Empty scan").max(128, "Code too long"),
  clientScanId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Invalid scan id"),
  device: z.string().max(80).optional(),
});
export type ScanRequest = z.input<typeof ScanRequestSchema>;

export type ScanErrorCode = "NOT_FOUND" | "CLOSED" | "UNSUPPORTED" | "IDEMPOTENCY_CONFLICT";
export class ScanError extends Error {
  constructor(
    readonly code: ScanErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ScanError";
  }
}

const HANDLERS: Partial<Record<BatchType, ScanHandler>> = {
  PICKUP: pickupHandler,
  WAREHOUSE_RECEIPT: receiptHandler,
  DISPATCH: dispatchHandler,
  RETURN_RECEIPT: returnReceiptHandler,
  MERCHANT_RETURN: merchantReturnHandler,
};

export type ScanResponse = {
  scanId: string;
  result: ScanResult;
  tone: "ok" | "warn" | "error";
  message: string;
  replay: boolean;
  order: { id: string; trackingCode: string; barcode: string; customerName: string; merchantName: string; zoneName: string } | null;
  item: { orderId: string; result: "PENDING" | "SCANNED" | "MISSING" | "UNEXPECTED"; expected: boolean; scannedAt: Date | null } | null;
  progress: BatchProgress;
};

/** Permission needed to scan into a batch of this type, or null if scanning is not built yet. */
export function scanPermission(type: BatchType): Permission | null {
  return HANDLERS[type]?.permission ?? null;
}

/** Whether `actor` may scan into `batch` (permission + pickup assignment). */
export function assertCanScan(actor: Actor, batch: Pick<BatchCtx, "type" | "assigneeId">) {
  const handler = HANDLERS[batch.type];
  if (!handler) throw new ScanError("UNSUPPORTED", `Scanning ${batch.type.toLowerCase()} batches arrives in a later phase`);
  authorize(actor, handler.permission);
  // Pickup employees may only scan into batches assigned to them (pickups, merchant handovers).
  if (actor.role === "PICKUP" && batch.assigneeId !== actor.id) throw new ForbiddenError(`${handler.permission} (not your batch)`);
  return handler;
}

export async function recordScan(actor: Actor, raw: ScanRequest): Promise<ScanResponse> {
  const input = ScanRequestSchema.parse(raw);
  const batch = await db.batch.findUnique({
    where: { id: input.batchId },
    select: { id: true, code: true, type: true, status: true, merchantId: true, assigneeId: true },
  });
  if (!batch) throw new ScanError("NOT_FOUND", "Batch not found");
  const handler = assertCanScan(actor, batch);

  const replayed = await replay(input);
  if (replayed) return replayed;

  let scanId: string;
  try {
    scanId = await db.$transaction(
      async (tx) => {
        const [locked] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM batches WHERE id = ${batch.id} FOR SHARE`;
        if (locked?.status !== "OPEN") throw new ScanError("CLOSED", `Batch ${batch.code} is closed — scans are no longer accepted`);
        const decision = await handler.decide(tx, { batch, code: input.code, actor });
        const scan = await tx.scanEvent.create({
          data: {
            clientScanId: input.clientScanId,
            batchId: batch.id,
            rawCode: input.code,
            orderId: decision.orderId ?? null,
            result: decision.result,
            message: decision.message,
            userId: actor.id,
            device: input.device,
          },
          select: { id: true },
        });
        if (decision.apply) await decision.apply(tx, scan.id);
        return scan.id;
      },
      { timeout: 15_000 },
    );
  } catch (e) {
    // Same clientScanId committed by a racing request: return that result.
    if (isUniqueViolation(e)) {
      const again = await replay(input);
      if (again) return again;
    }
    throw e;
  }
  return respond(scanId, false);
}

async function replay(input: z.output<typeof ScanRequestSchema>) {
  const prior = await db.scanEvent.findUnique({ where: { clientScanId: input.clientScanId }, select: { id: true, batchId: true, rawCode: true } });
  if (!prior) return null;
  if (prior.batchId !== input.batchId || prior.rawCode !== input.code) {
    throw new ScanError("IDEMPOTENCY_CONFLICT", "This scan id was already used for a different code");
  }
  return respond(prior.id, true);
}

async function respond(scanId: string, replay: boolean): Promise<ScanResponse> {
  const s = await db.scanEvent.findUniqueOrThrow({
    where: { id: scanId },
    select: {
      id: true, result: true, message: true, batchId: true, orderId: true,
      order: { select: { id: true, trackingCode: true, barcode: true, customerName: true, merchant: { select: { name: true } }, zone: { select: { name: true } } } },
    },
  });
  const item = s.orderId && s.batchId
    ? await db.batchItem.findUnique({ where: { batchId_orderId: { batchId: s.batchId, orderId: s.orderId } }, select: { orderId: true, result: true, expected: true, scannedAt: true } })
    : null;
  return {
    scanId: s.id,
    result: s.result,
    tone: SCAN_RESULT_META[s.result].tone,
    message: s.message ?? SCAN_RESULT_META[s.result].label,
    replay,
    order: s.order
      ? { id: s.order.id, trackingCode: s.order.trackingCode, barcode: s.order.barcode, customerName: s.order.customerName, merchantName: s.order.merchant.name, zoneName: s.order.zone.name }
      : null,
    item,
    progress: await batchProgress(s.batchId!),
  };
}

function isUniqueViolation(e: unknown) {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: unknown }).code === "P2002";
}
