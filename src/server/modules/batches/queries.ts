import "server-only";
import type { BatchType } from "@/generated/prisma/enums";
import { db } from "@/server/db";

export async function listBatches(type: BatchType, opts: { take?: number; assigneeId?: string } = {}) {
  const batches = await db.batch.findMany({
    where: { type, ...(opts.assigneeId ? { assigneeId: opts.assigneeId } : {}) },
    orderBy: [{ status: "asc" }, { openedAt: "desc" }],
    take: opts.take ?? 50,
    include: { merchant: { select: { id: true, name: true, code: true } }, assignee: { select: { id: true, name: true } } },
  });
  const counts = await db.batchItem.groupBy({ by: ["batchId", "result"], where: { batchId: { in: batches.map((b) => b.id) } }, _count: true });
  return batches.map((b) => {
    const mine = counts.filter((c) => c.batchId === b.id);
    const n = (r: string) => mine.find((c) => c.result === r)?._count ?? 0;
    return { ...b, expected: mine.reduce((a, c) => a + c._count, 0), scanned: n("SCANNED"), missing: n("MISSING"), pending: n("PENDING"), unexpected: n("UNEXPECTED") };
  });
}
export type BatchRow = Awaited<ReturnType<typeof listBatches>>[number];

export async function getBatch(id: string) {
  return db.batch.findUnique({
    where: { id },
    include: {
      merchant: { select: { id: true, name: true, code: true } },
      assignee: { select: { name: true } },
      openedBy: { select: { name: true } },
      items: {
        orderBy: [{ result: "asc" }, { scannedAt: "asc" }],
        include: { order: { select: { id: true, trackingCode: true, barcode: true, customerName: true, codAmount: true, currency: true, status: true, custody: true, zone: { select: { name: true } } } } },
      },
      scanEvents: { orderBy: { createdAt: "desc" }, take: 30, include: { user: { select: { name: true } } } },
    },
  });
}

export type BatchProgress = { expected: number; scanned: number; pending: number; missing: number; unexpected: number };

/** Item counts for one batch. "expected" counts only items on the original list. */
export async function batchProgress(batchId: string): Promise<BatchProgress> {
  const rows = await db.batchItem.groupBy({ by: ["result", "expected"], where: { batchId }, _count: true });
  const n = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter(pred).reduce((a, r) => a + r._count, 0);
  return {
    expected: n((r) => r.expected),
    scanned: n((r) => r.expected && r.result === "SCANNED"),
    pending: n((r) => r.result === "PENDING"),
    missing: n((r) => r.result === "MISSING"),
    unexpected: n((r) => r.result === "UNEXPECTED"),
  };
}
