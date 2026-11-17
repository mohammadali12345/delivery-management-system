// Driver cash settlements (one driver, one currency).
//
//   Open (preparation, nothing posted) → openSettlement / voidSettlement
//   Confirm (cash counted, posts)      → confirmSettlement  — refused while posting is disabled
//
// Expected cash = the amounts drivers recorded as collected on delivery (not the
// expected COD, which may differ when a discrepancy was reported). Every delivery
// is in at most one active settlement (partial unique index).
import "server-only";
import { z } from "zod";
import type { Currency } from "@/generated/prisma/enums";
import { InvalidAmountError, Money } from "@/domain/money";
import { cod } from "@/domain/state/order-states";
import { authorize, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db, type DbTx } from "@/server/db";
import { postJournal, type PostLine } from "@/server/ledger/ledger";
import { accounts, assertPostingEnabled, FinanceError, financePolicy, nextDocCode } from "./common";

/** Deliveries whose cash a driver still holds and that are in no active settlement. */
function unsettledWhere(driverId: string, currency?: Currency) {
  return { driverId, codStatus: "HELD_BY_DRIVER" as const, ...(currency ? { currency } : {}), settlementItems: { none: { active: true } } };
}

/** Per driver and currency: cash expected, number of deliveries, discrepancies, and returns still held. */
export async function settlementCandidates() {
  const [groups, discrepancies, returnsHeld, open] = await Promise.all([
    db.order.groupBy({ by: ["driverId", "currency"], where: { codStatus: "HELD_BY_DRIVER", settlementItems: { none: { active: true } } }, _sum: { codCollected: true }, _count: true }),
    db.order.groupBy({ by: ["driverId"], where: { codStatus: "HELD_BY_DRIVER", codDiscrepancy: true }, _count: true }),
    db.order.groupBy({ by: ["custodyHolderId"], where: { custody: "WITH_DRIVER", status: "CANCELLED" }, _count: true }),
    db.driverSettlement.findMany({ where: { status: "OPEN" }, select: { id: true, code: true, driverId: true, currency: true, expectedAmount: true } }),
  ]);
  const ids = [...new Set([...groups.map((g) => g.driverId!), ...open.map((o) => o.driverId)])];
  const drivers = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  return drivers.map((d) => ({
    ...d,
    unsettled: groups.filter((g) => g.driverId === d.id).map((g) => ({ currency: g.currency, count: g._count, amount: Money.of(g._sum.codCollected?.toString() ?? "0", g.currency) })),
    discrepancies: discrepancies.find((x) => x.driverId === d.id)?._count ?? 0,
    returnsHeld: returnsHeld.find((x) => x.custodyHolderId === d.id)?._count ?? 0,
    open: open.filter((o) => o.driverId === d.id),
  }));
}

export const OpenSettlementSchema = z.object({ driverId: z.string().min(1), currency: z.enum(["USD", "LBP"]) });

/** Prepares a settlement with every unsettled delivery of the driver in that currency. Nothing is posted. */
export async function openSettlement(actor: Actor, raw: z.input<typeof OpenSettlementSchema>) {
  authorize(actor, "accounting.settlements");
  const input = OpenSettlementSchema.parse(raw);
  const driver = await db.user.findUnique({ where: { id: input.driverId }, select: { id: true, name: true, role: true } });
  if (!driver || driver.role !== "DRIVER") throw new FinanceError("Driver not found");
  const existing = await db.driverSettlement.findFirst({ where: { driverId: driver.id, currency: input.currency, status: "OPEN" }, select: { code: true } });
  if (existing) throw new FinanceError(`${driver.name} already has an open ${input.currency} settlement (${existing.code})`);
  return db.$transaction(
    async (tx) => {
      const ids = (await tx.order.findMany({ where: unsettledWhere(driver.id, input.currency), select: { id: true }, orderBy: { id: "asc" } })).map((o) => o.id);
      if (ids.length === 0) throw new FinanceError(`${driver.name} holds no unsettled ${input.currency} cash`);
      const locked = await tx.$queryRaw<{ id: string; codCollected: string | null; codStatus: string }[]>`
        SELECT id, "codCollected"::text, "codStatus" FROM orders WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
      const rows = locked.filter((o) => o.codStatus === "HELD_BY_DRIVER");
      const expected = Money.sum(rows.map((o) => Money.of(o.codCollected ?? "0", input.currency)), input.currency);
      const code = await nextDocCode(tx, "SET", "driver_settlements");
      const s = await tx.driverSettlement.create({
        data: { code, driverId: driver.id, currency: input.currency, expectedAmount: expected.toStorage(), preparedById: actor.id },
        select: { id: true, code: true },
      });
      await tx.driverSettlementItem.createMany({ data: rows.map((o) => ({ settlementId: s.id, orderId: o.id, amount: o.codCollected ?? "0" })) });
      await audit({ actorId: actor.id, action: "settlement.open", entityType: "DriverSettlement", entityId: s.id, after: { code, driverId: driver.id, currency: input.currency, deliveries: rows.length, expected: expected.toStorage() } }, tx);
      return { id: s.id, code, deliveries: rows.length, expected: expected.toStorage() };
    },
    { timeout: 60_000 },
  );
}

async function lockSettlement(tx: DbTx, id: string) {
  const [s] = await tx.$queryRaw<{ id: string; code: string; status: string; driverId: string; currency: Currency; expectedAmount: string }[]>`
    SELECT id, code, status, "driverId", currency, "expectedAmount"::text FROM driver_settlements WHERE id = ${id} FOR UPDATE`;
  if (!s) throw new FinanceError("Settlement not found");
  return s;
}

export async function voidSettlement(actor: Actor, id: string, reason: string) {
  authorize(actor, "accounting.settlements");
  if (!reason || reason.trim().length < 3) throw new FinanceError("Give a reason");
  return db.$transaction(async (tx) => {
    const s = await lockSettlement(tx, id);
    if (s.status !== "OPEN") throw new FinanceError(`Settlement ${s.code} is ${s.status.toLowerCase()} — only open settlements can be voided`);
    await tx.driverSettlement.update({ where: { id }, data: { status: "VOIDED", voidedAt: new Date(), voidReason: reason.trim() } });
    await tx.driverSettlementItem.updateMany({ where: { settlementId: id, active: true }, data: { active: false } });
    await audit({ actorId: actor.id, action: "settlement.void", entityType: "DriverSettlement", entityId: id, after: { code: s.code, reason } }, tx);
  });
}

export const ConfirmSettlementSchema = z.object({
  received: z.string().trim().min(1, "Enter the cash received"),
  note: z.string().trim().max(500).optional(),
});

/**
 * Confirms the cash counted. Posts the driver's COD collections (Dr driver · Cr
 * COD clearing, per delivery) and the cash received (Dr cash box · Cr driver).
 * A shortage stays on the driver's account (proposed policy, OPEN_QUESTIONS #7).
 * Refused while posting is disabled.
 */
export async function confirmSettlement(actor: Actor, id: string, raw: z.input<typeof ConfirmSettlementSchema>) {
  authorize(actor, "accounting.settlements");
  assertPostingEnabled("Confirming driver settlements");
  const input = ConfirmSettlementSchema.parse(raw);
  return db.$transaction(
    async (tx) => {
      const s = await lockSettlement(tx, id);
      if (s.status !== "OPEN") throw new FinanceError(`Settlement ${s.code} is already ${s.status.toLowerCase()}`);
      const cur = s.currency;
      let received: Money;
      try {
        received = Money.parse(input.received, cur);
      } catch (e) {
        throw new FinanceError(e instanceof InvalidAmountError ? e.message : "Enter a valid amount");
      }
      const expected = Money.of(s.expectedAmount, cur);
      const difference = received.minus(expected);
      if (!difference.isZero() && (!input.note || input.note.length < 3)) throw new FinanceError(`The cash differs from the expected ${expected.format()} — explain the difference in a note`);

      const items = await tx.driverSettlementItem.findMany({ where: { settlementId: id, active: true }, select: { orderId: true, amount: true }, orderBy: { orderId: "asc" } });
      const ids = items.map((i) => i.orderId);
      const locked = await tx.$queryRaw<{ id: string; codStatus: string }[]>`SELECT id, "codStatus" FROM orders WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
      if (locked.some((o) => o.codStatus !== "HELD_BY_DRIVER")) throw new FinanceError("A delivery in this settlement changed meanwhile — void it and prepare a new one");

      const driver = await tx.user.findUniqueOrThrow({ where: { id: s.driverId }, select: { name: true } });
      const [driverAcc, clearing, cash] = await Promise.all([accounts.driver(tx, s.driverId, cur, driver.name), accounts.codClearing(tx, cur), accounts.funds(tx, "CASH", cur)]);

      // 1. The cash each delivery put in the driver's hands.
      const codLines: PostLine[] = [];
      for (const i of items) {
        const k = Money.of(i.amount.toString(), cur);
        if (k.isZero()) continue;
        codLines.push({ accountId: driverAcc.id, amount: k.toStorage(), orderId: i.orderId }, { accountId: clearing.id, amount: k.negate().toStorage(), orderId: i.orderId });
      }
      const codJournal = codLines.length
        ? await postJournal({ idempotencyKey: `settlement:${s.id}:cod`, type: "COD_COLLECTED", memo: `COD collected by ${driver.name} · ${s.code}`, postedById: actor.id, sourceType: "DriverSettlement", sourceId: s.id, lines: codLines }, tx)
        : null;
      // 2. The cash handed over.
      const receiptJournal = !received.isZero()
        ? await postJournal({
            idempotencyKey: `settlement:${s.id}:receipt`,
            type: "DRIVER_SETTLEMENT",
            memo: `Cash received from ${driver.name} · ${s.code}${difference.isZero() ? "" : ` (difference ${difference.format()})`}`,
            postedById: actor.id,
            sourceType: "DriverSettlement",
            sourceId: s.id,
            lines: [{ accountId: cash.id, amount: received.toStorage() }, { accountId: driverAcc.id, amount: received.negate().toStorage() }],
          }, tx)
        : null;
      const journalId = codJournal?.journalId ?? receiptJournal?.journalId;
      if (!journalId) throw new FinanceError("Nothing to post: no cash expected and none received");

      for (const o of locked) cod.assert(o.codStatus as "HELD_BY_DRIVER", "SETTLED");
      await tx.order.updateMany({ where: { id: { in: ids } }, data: { codStatus: "SETTLED" } });
      await tx.orderEvent.createMany({ data: ids.map((orderId) => ({ orderId, type: "COD_SETTLED", dimension: "finance", fromState: "HELD_BY_DRIVER", toState: "SETTLED", note: `Cash settled in ${s.code}`, actorId: actor.id })) });
      await tx.driverSettlement.update({
        where: { id },
        data: { status: "CONFIRMED", receivedAmount: received.toStorage(), difference: difference.toStorage(), note: input.note || null, confirmedById: actor.id, confirmedAt: new Date(), journalId },
      });
      await audit({ actorId: actor.id, action: "settlement.confirm", entityType: "DriverSettlement", entityId: id, after: { code: s.code, expected: expected.toStorage(), received: received.toStorage(), difference: difference.toStorage(), shortagePolicy: financePolicy().shortage, note: input.note ?? null } }, tx);
      return { expected: expected.toStorage(), received: received.toStorage(), difference: difference.toStorage() };
    },
    { timeout: 60_000 },
  );
}
