// A driver's orders by stage (domain/state/driver-stage.ts). The filters below are the
// database form of driverStage(); tests/integration/driver-assignments.test.ts checks
// that every order a filter returns classifies to that same stage.
import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { CURRENT_STAGES, DRIVER_STAGES, driverStage, type DriverStage } from "@/domain/state/driver-stage";
import type { Actor } from "@/server/auth/guard";
import { db } from "@/server/db";
import { orderScope } from "@/server/modules/orders/scope";

const inHand = (d: string): Prisma.OrderWhereInput => ({ custody: "WITH_DRIVER", custodyHolderId: d });
const assigned = (d: string): Prisma.OrderWhereInput => ({ custody: "AT_WAREHOUSE", assignedBatch: { status: "OPEN", assigneeId: d } });
const failedBy = (d: string): Prisma.OrderWhereInput => ({ attempts: { some: { driverId: d, outcome: "FAILED" } } });

export function stageWhere(stage: DriverStage, d: string): Prisma.OrderWhereInput {
  switch (stage) {
    case "ASSIGNED":
      return assigned(d);
    case "RECEIVED":
      return { ...inHand(d), status: "OUT_FOR_DELIVERY", assignedBatchId: { not: null } };
    case "OUT_FOR_DELIVERY":
      return { ...inHand(d), OR: [{ status: { in: ["ATTEMPTED", "POSTPONED"] } }, { status: "OUT_FOR_DELIVERY", assignedBatchId: null }] };
    case "RETURNING":
      return { ...inHand(d), status: "CANCELLED" };
    case "DELIVERED":
      return { driverId: d, status: "DELIVERED", NOT: inHand(d) };
    case "CANCELLED_FAILED":
      return { driverId: d, NOT: [inHand(d), assigned(d)], status: { not: "DELIVERED" }, OR: [{ status: "CANCELLED" }, failedBy(d)] };
  }
}

export type DriverFilter = DriverStage | "CURRENT" | "ALL";
export function filterWhere(f: DriverFilter, d: string): Prisma.OrderWhereInput {
  if (f === "CURRENT") return { OR: CURRENT_STAGES.map((s) => stageWhere(s, d)) };
  if (f === "ALL") return { OR: [{ driverId: d }, inHand(d), assigned(d)] };
  return stageWhere(f, d);
}

const stageSelect = {
  status: true, custody: true, custodyHolderId: true, driverId: true, assignedBatchId: true,
  assignedBatch: { select: { status: true, assigneeId: true } },
} as const;

/** Adds each row's stage for one driver (stage fields and failed attempts read in two queries). */
export async function withStages<T extends { id: string }>(rows: T[], d: string): Promise<(T & { stage: DriverStage | null })[]> {
  const ids = rows.map((r) => r.id);
  const [state, failed] = await Promise.all([
    db.order.findMany({ where: { id: { in: ids } }, select: { id: true, ...stageSelect } }),
    db.deliveryAttempt.findMany({ where: { driverId: d, outcome: "FAILED", orderId: { in: ids } }, select: { orderId: true } }),
  ]);
  const failedIds = new Set(failed.map((a) => a.orderId));
  const byId = new Map(state.map((o) => [o.id, driverStage({ ...o, failedByDriver: failedIds.has(o.id) }, d)]));
  return rows.map((r) => ({ ...r, stage: byId.get(r.id) ?? null }));
}

/** Order count per stage for one driver (respecting the viewer's order scope). */
export async function driverStageCounts(actor: Actor, d: string) {
  const scope = orderScope(actor);
  const counts = await Promise.all(DRIVER_STAGES.map((s) => db.order.count({ where: { AND: [scope, stageWhere(s, d)] } })));
  const all = await db.order.count({ where: { AND: [scope, filterWhere("ALL", d)] } });
  const by = Object.fromEntries(DRIVER_STAGES.map((s, i) => [s, counts[i]!])) as Record<DriverStage, number>;
  return { ...by, CURRENT: CURRENT_STAGES.reduce((n, s) => n + by[s], 0), ALL: all };
}

/**
 * Current workload of every driver, by stage: one query for everything assigned to or
 * held by a driver, classified with the same driverStage() the driver page uses.
 */
export async function workloadByDriver(actor: Actor, driverIds: string[]) {
  const empty = () => ({ ASSIGNED: 0, RECEIVED: 0, OUT_FOR_DELIVERY: 0, RETURNING: 0 });
  const out = new Map(driverIds.map((id) => [id, empty()]));
  if (!driverIds.length) return out;
  const rows = await db.order.findMany({
    where: {
      AND: [
        orderScope(actor),
        { OR: [{ custody: "WITH_DRIVER", custodyHolderId: { in: driverIds } }, { custody: "AT_WAREHOUSE", assignedBatch: { status: "OPEN", assigneeId: { in: driverIds } } }] },
      ],
    },
    select: stageSelect,
  });
  for (const r of rows) {
    const d = r.custody === "WITH_DRIVER" ? r.custodyHolderId! : r.assignedBatch!.assigneeId!;
    const s = driverStage(r, d);
    if (s && s !== "DELIVERED" && s !== "CANCELLED_FAILED") out.get(d)![s]++;
  }
  return out;
}
