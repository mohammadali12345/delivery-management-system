// Demo "Skip scan": a simulated scan is the same request as a real scan (same engine,
// permissions and transitions), tagged with its own device, and the server refuses it
// in production.
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/server/auth/guard";
import { db } from "@/server/db";
import { SIMULATED_SCAN_DEVICE } from "@/domain/scan-simulation";
import { scanSimulationEnabled } from "@/server/scan-simulation";
import { createPickupBatch } from "@/server/modules/batches/service";
import { asActor, makeMerchant, makeOrders, makeUser, makeZone, resetDb } from "../helpers";

// scanAction reads the signed-in user from the session cookie; stand in for it.
let signedIn: Actor | null = null;
vi.mock("@/server/auth/guard", async (orig) => ({ ...(await orig<typeof import("@/server/auth/guard")>()), getActor: async () => signedIn }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const { scanAction } = await import("@/app/(app)/batches/actions");

let ops: Actor, pickupA: Actor, pickupB: Actor, merchant: { id: string };
let orders: Awaited<ReturnType<typeof makeOrders>>;
let batchId: string;

const simulated = (code: string) => scanAction({ batchId, code, clientScanId: randomUUID().replaceAll("-", ""), device: SIMULATED_SCAN_DEVICE });

beforeEach(async () => {
  await resetDb();
  ops = asActor(await makeUser("OPS_MANAGER"));
  pickupA = asActor(await makeUser("PICKUP"));
  pickupB = asActor(await makeUser("PICKUP"));
  merchant = await makeMerchant("SIM");
  const zone = await makeZone();
  orders = await makeOrders(3, { merchantId: merchant.id, zoneId: zone.id, createdById: ops.id });
  batchId = (await createPickupBatch(ops, { merchantId: merchant.id, assigneeId: pickupA.id })).id;
});
afterEach(() => {
  vi.unstubAllEnvs();
  signedIn = null;
});

describe("Skip scan (simulated scan)", () => {
  it("is on in local dev and tests, off in production or when SCAN_SIMULATION=off", () => {
    expect(scanSimulationEnabled()).toBe(true);
    vi.stubEnv("SCAN_SIMULATION", "off");
    expect(scanSimulationEnabled()).toBe(false);
    vi.unstubAllEnvs();
    vi.stubEnv("NODE_ENV", "production");
    expect(scanSimulationEnabled()).toBe(false);
  });

  it("records a normal scan through the engine, tagged as simulated", async () => {
    signedIn = pickupA;
    const r = await simulated(orders[0]!.trackingCode);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.result).toBe("OK");
    expect(r.data.progress.scanned).toBe(1);

    const order = await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } });
    expect(order.custody).toBe("WITH_PICKUP_AGENT");
    expect(order.custodyHolderId).toBe(pickupA.id);
    const event = await db.scanEvent.findFirstOrThrow({ where: { batchId, orderId: order.id } });
    expect(event.device).toBe(SIMULATED_SCAN_DEVICE);
  });

  it("keeps the same validations: a second skip is a duplicate, not a second collection", async () => {
    signedIn = pickupA;
    await simulated(orders[1]!.trackingCode);
    const again = await simulated(orders[1]!.trackingCode);
    expect(again.ok && again.data.result).toBe("DUPLICATE");
    expect(await db.custodyEvent.count({ where: { orderId: orders[1]!.id, toCustody: "WITH_PICKUP_AGENT" } })).toBe(1);
  });

  it("keeps the same permissions: another pickup employee cannot skip-scan this batch", async () => {
    signedIn = pickupB;
    const r = await simulated(orders[0]!.trackingCode);
    expect(r.ok).toBe(false);
    expect((await db.order.findUniqueOrThrow({ where: { id: orders[0]!.id } })).custody).toBe("AT_MERCHANT");
  });

  it("is refused by the server in production, while a real scan still works", async () => {
    vi.stubEnv("NODE_ENV", "production");
    signedIn = pickupA;
    const r = await simulated(orders[2]!.trackingCode);
    expect(r).toEqual({ ok: false, error: "Simulated scans are only available in local demo mode" });
    expect(await db.scanEvent.count({ where: { batchId } })).toBe(0);

    const real = await scanAction({ batchId, code: orders[2]!.barcode, clientScanId: randomUUID().replaceAll("-", ""), device: "web" });
    expect(real.ok && real.data.result).toBe("OK");
  });
});
