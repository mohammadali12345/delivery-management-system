import "server-only";
import type { BatchType } from "@/generated/prisma/enums";
import { db } from "@/server/db";

export async function listBatches(type: BatchType, opts: { take?: number; assigneeId?: string; status?: "OPEN" | "CLOSED" | "CANCELLED"; notStatus?: "OPEN" } = {}) {
  const batches = await db.batch.findMany({
    where: {
      type,
      ...(opts.assigneeId ? { assigneeId: opts.assigneeId } : {}),
      ...(opts.status ? { status: opts.status } : opts.notStatus ? { status: { not: opts.notStatus } } : {}),
    },
    orderBy: [{ status: "asc" }, { openedAt: "desc" }],
    take: opts.take ?? 50,
    include: { merchant: { select: { id: true, name: true, code: true } }, assignee: { select: { id: true, name: true } } },
  });
  const counts = await db.batchItem.groupBy({ by: ["batchId", "result"], where: { batchId: { in: batches.map((b) => b.id) } }, _count: true });
  return batches.map((b) => {
    const mine = counts.filter((c) => c.batchId === b.id);
    const n = (r: string) => mine.find((c) => c.result === r)?._count ?? 0;
    const all = mine.reduce((a, c) => a + c._count, 0);
    return { ...b, expected: all - n("UNEXPECTED"), scanned: n("SCANNED"), missing: n("MISSING"), pending: n("PENDING"), unexpected: n("UNEXPECTED") };
  });
}
export type BatchRow = Awaited<ReturnType<typeof listBatches>>[number];

export async function getBatch(id: string) {
  return db.batch.findUnique({
    where: { id },
    include: {
      merchant: { select: { id: true, name: true, code: true } },
      assignee: { select: { id: true, name: true } },
      openedBy: { select: { name: true } },
      closedBy: { select: { name: true } },
      receivedIn: { select: { id: true, code: true, status: true } },
      sources: { select: { id: true, code: true, merchant: { select: { name: true } }, assignee: { select: { name: true } } }, orderBy: { code: "asc" } },
      items: {
        orderBy: [{ result: "asc" }, { scannedAt: "desc" }],
        include: {
          order: {
            select: {
              id: true, trackingCode: true, barcode: true, customerName: true, codAmount: true, currency: true, status: true, custody: true,
              zone: { select: { name: true } }, merchant: { select: { name: true } },
            },
          },
        },
      },
      scanEvents: { orderBy: { createdAt: "desc" }, take: 40, include: { user: { select: { name: true } }, order: { select: { id: true, trackingCode: true, customerName: true } } } },
    },
  });
}
export type BatchFull = NonNullable<Awaited<ReturnType<typeof getBatch>>>;

/** Closed pickup batches whose packages have not been taken into a warehouse receipt yet. */
export async function incomingPickups() {
  const batches = await db.batch.findMany({
    where: { type: "PICKUP", status: "CLOSED", receivedInId: null },
    orderBy: { closedAt: "asc" },
    take: 100,
    include: { merchant: { select: { name: true, code: true } }, assignee: { select: { name: true } } },
  });
  const counts = await db.batchItem.groupBy({
    by: ["batchId"],
    where: { batchId: { in: batches.map((b) => b.id) }, result: { in: ["SCANNED", "UNEXPECTED"] }, order: { custody: "WITH_PICKUP_AGENT" } },
    _count: true,
  });
  return batches.map((b) => ({ ...b, inbound: counts.find((c) => c.batchId === b.id)?._count ?? 0 }));
}

/** Active merchants with the number of registered packages ready to collect (not in an open pickup). */
export async function pickupCandidates() {
  const [merchants, ready, open] = await Promise.all([
    db.merchant.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    db.order.groupBy({
      by: ["merchantId"],
      where: { status: "REGISTERED", custody: "AT_MERCHANT", batchItems: { none: { batch: { type: "PICKUP", status: "OPEN" } } } },
      _count: true,
    }),
    db.batch.findMany({ where: { type: "PICKUP", status: "OPEN" }, select: { id: true, code: true, merchantId: true } }),
  ]);
  return merchants.map((m) => ({ ...m, ready: ready.find((r) => r.merchantId === m.id)?._count ?? 0, openBatch: open.find((b) => b.merchantId === m.id) ?? null }));
}

export async function pickupEmployees() {
  return db.user.findMany({ where: { role: "PICKUP", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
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
