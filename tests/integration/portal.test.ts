// Phase 6 — merchant portal data isolation and the merchant-safe tracking view.
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { ForbiddenError } from "@/server/auth/guard";
import { portalAdjustments, portalAdvances, portalOrder } from "@/server/modules/portal/queries";
import { listOrders } from "@/server/modules/orders/queries";
import { merchantTracking } from "@/domain/merchant-tracking";
import { asActor, makeMerchant, makeOrders, makeUser, makeZone, resetDb, type TestActor } from "../helpers";

let a: { id: string }, b: { id: string }, zone: { id: string };
let merchantA: TestActor, merchantB: TestActor, ops: TestActor;

beforeEach(async () => {
  await resetDb();
  a = await makeMerchant("PA");
  b = await makeMerchant("PB");
  zone = await makeZone();
  merchantA = asActor(await makeUser("MERCHANT", a.id));
  merchantB = asActor(await makeUser("MERCHANT", b.id));
  ops = asActor(await makeUser("OPS_MANAGER"));
});

async function advance(merchantId: string, status: "DRAFT" | "APPROVED" | "PAID", code: string) {
  return db.merchantAdvance.create({
    data: {
      code, merchantId, currency: "USD", status, grossCod: "10", fees: "1", netPayable: "9", paidAmount: status === "PAID" ? "9" : "0",
      createdById: ops.id, journalId: status === "DRAFT" ? null : `j_${code}`,
    },
  });
}

describe("Merchant portal isolation (enforced on the server)", () => {
  it("never returns another merchant's order, advance or adjustment", async () => {
    const [oa] = await makeOrders(1, { merchantId: a.id, zoneId: zone.id, createdById: ops.id });
    const [ob] = await makeOrders(1, { merchantId: b.id, zoneId: zone.id, createdById: ops.id });
    expect(await portalOrder(merchantA, oa!.id)).not.toBeNull();
    expect(await portalOrder(merchantA, ob!.id)).toBeNull();
    expect((await listOrders(merchantA, { page: 1, pageSize: 50 })).rows.map((r) => r.id)).toEqual([oa!.id]);

    await advance(a.id, "APPROVED", "ADV-A-1");
    await advance(a.id, "DRAFT", "ADV-A-2"); // drafts are internal
    await advance(b.id, "PAID", "ADV-B-1");
    expect((await portalAdvances(merchantA)).map((x) => x.code)).toEqual(["ADV-A-1"]);
    expect((await portalAdvances(merchantB)).map((x) => x.code)).toEqual(["ADV-B-1"]);

    await db.financialAdjustment.create({ data: { code: "ADJ-A-1", merchantId: a.id, currency: "USD", type: "RETURN_FEE", amount: "2", reason: "Return fee", requestedById: ops.id, status: "PENDING_APPROVAL" } });
    await db.financialAdjustment.create({ data: { code: "ADJ-A-2", merchantId: a.id, currency: "USD", type: "RETURN_FEE", amount: "2", reason: "Return fee", requestedById: ops.id, status: "APPROVED", journalId: "j_adj" } });
    expect((await portalAdjustments(merchantA)).map((x) => x.code)).toEqual(["ADJ-A-2"]);
    expect(await portalAdjustments(merchantB)).toEqual([]);
  });

  it("refuses portal queries for staff accounts", async () => {
    await expect(portalAdvances(ops)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("Merchant tracking view", () => {
  it("shows plain-language steps and hides internal events and free-text notes", () => {
    const at = (m: number) => new Date(Date.UTC(2026, 10, 1, 8, m));
    const steps = merchantTracking([
      { type: "CREATED", note: "Order registered by Lara", createdAt: at(0) },
      { type: "PICKED_UP", note: "Collected by pickup employee · PK-1", createdAt: at(10) },
      { type: "RECEIVED", note: "Received and verified at warehouse · WR-1", createdAt: at(20) },
      { type: "ADVANCE_DRAFTED", note: "Included in draft advance ADV-1", createdAt: at(21) },
      { type: "ASSIGNED", note: "Assigned to Ahmad in DS-1", createdAt: at(22) },
      { type: "REASSIGNED", note: "Moved from DS-1 to DS-2: van full", createdAt: at(23) },
      { type: "LOADED", note: "Loaded onto driver · DS-2", createdAt: at(30) },
      { type: "ATTEMPT_FAILED", note: "Customer not answering — neighbour said he travelled (recorded by Marc)", createdAt: at(40) },
      { type: "CANCEL_REQUESTED", note: "Cancellation requested: refused", createdAt: at(41) },
      { type: "KEPT_BY_DRIVER", note: "Driver keeps it", createdAt: at(42) },
      { type: "POSTPONED", note: "Until 2026-11-03: Customer asked to come later — private note", createdAt: at(50) },
      { type: "DELIVERED", note: "Delivered to recipient", createdAt: at(60) },
    ]);
    expect(steps.map((s) => s.title)).toEqual([
      "Order registered",
      "Collected from you",
      "Received and checked at our warehouse",
      "Out for delivery",
      "Delivery attempt — Customer not answering",
      "Delivery postponed to 2026-11-03",
      "Delivered to the customer",
    ]);
    const all = JSON.stringify(steps);
    for (const secret of ["Ahmad", "Marc", "Lara", "neighbour", "private note", "van full", "ADV-1", "DS-"]) expect(all).not.toContain(secret);
  });
});
