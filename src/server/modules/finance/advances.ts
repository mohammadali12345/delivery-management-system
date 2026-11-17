// Merchant advances.
//
//   Draft (calculation only, nothing owed)  → createAdvanceDraft / removeFromDraft / discardDraft
//   Approve (posts the journal)             → approveAdvance        ┐ refused while posting
//   Pay (one or more payments)              → recordAdvancePayment  ┘ is disabled
//
// One advance = one merchant + one currency. Amounts are exact decimals (Money)
// and snapshotted per order when the order joins the draft. An order is in at most
// one active advance (partial unique index). Warehouse verification only makes an
// order ELIGIBLE; nothing here runs automatically.
import "server-only";
import { z } from "zod";
import type { Currency } from "@/generated/prisma/enums";
import { InvalidAmountError, Money } from "@/domain/money";
import { merchantFinance } from "@/domain/state/order-states";
import { authorize, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db, type DbTx } from "@/server/db";
import { postJournal, type PostLine } from "@/server/ledger/ledger";
import { accounts, assertPostingEnabled, FinanceError, financePolicy, nextDocCode } from "./common";

type LockedAdvance = { id: string; code: string; status: string; merchantId: string; currency: Currency; grossCod: string; fees: string; offsets: string; netPayable: string; paidAmount: string };

async function lockAdvance(tx: DbTx, id: string) {
  const [a] = await tx.$queryRaw<LockedAdvance[]>`
    SELECT id, code, status, "merchantId", currency, "grossCod"::text, fees::text, offsets::text, "netPayable"::text, "paidAmount"::text
      FROM merchant_advances WHERE id = ${id} FOR UPDATE`;
  if (!a) throw new FinanceError("Advance not found");
  return a;
}

/** Recomputes a draft's totals from its active items (offsets are set at approval). */
async function recalc(tx: DbTx, advanceId: string, currency: Currency) {
  const items = await tx.merchantAdvanceItem.findMany({ where: { advanceId, active: true }, select: { codAmount: true, deliveryFee: true } });
  const gross = Money.sum(items.map((i) => Money.of(i.codAmount.toString(), currency)), currency);
  const fees = Money.sum(items.map((i) => Money.of(i.deliveryFee.toString(), currency)), currency);
  await tx.merchantAdvance.update({
    where: { id: advanceId },
    data: { grossCod: gross.toStorage(), fees: fees.toStorage(), offsets: "0", netPayable: gross.minus(fees).toStorage(), version: { increment: 1 } },
  });
  return { count: items.length, gross, fees };
}

/** Eligible orders per merchant and currency (USD and LBP never combined). */
export async function eligibleSummary(merchantId?: string) {
  const groups = await db.order.groupBy({
    by: ["merchantId", "currency"],
    where: { merchantFinStatus: "ELIGIBLE", status: { not: "CANCELLED" }, ...(merchantId ? { merchantId } : {}) },
    _sum: { codAmount: true, deliveryFee: true },
    _count: true,
  });
  return groups.map((g) => {
    const gross = Money.of(g._sum.codAmount?.toString() ?? "0", g.currency);
    const fees = Money.of(g._sum.deliveryFee?.toString() ?? "0", g.currency);
    return { merchantId: g.merchantId, currency: g.currency, count: g._count, gross, fees, net: gross.minus(fees) };
  });
}

export const DraftSchema = z.object({
  merchantId: z.string().min(1),
  currency: z.enum(["USD", "LBP"]),
  /** Restrict the draft to these orders; default: every eligible order. */
  orderIds: z.array(z.string().min(1)).max(2000).optional(),
});

/**
 * Prepares a draft advance from eligible (warehouse-verified, not cancelled)
 * orders. A draft is a calculation only: no journal, nothing owed.
 */
export async function createAdvanceDraft(actor: Actor, raw: z.input<typeof DraftSchema>) {
  authorize(actor, "accounting.advances");
  const input = DraftSchema.parse(raw);
  const merchant = await db.merchant.findUnique({ where: { id: input.merchantId }, select: { id: true, name: true } });
  if (!merchant) throw new FinanceError("Merchant not found");
  const existing = await db.merchantAdvance.findFirst({ where: { merchantId: merchant.id, currency: input.currency, status: "DRAFT" }, select: { id: true, code: true } });
  if (existing) throw new FinanceError(`${merchant.name} already has a draft ${input.currency} advance (${existing.code})`);

  return db.$transaction(
    async (tx) => {
      const where = { merchantId: merchant.id, currency: input.currency, merchantFinStatus: "ELIGIBLE" as const, status: { not: "CANCELLED" as const }, ...(input.orderIds ? { id: { in: input.orderIds } } : {}) };
      const ids = (await tx.order.findMany({ where, select: { id: true }, orderBy: { id: "asc" } })).map((o) => o.id);
      if (ids.length === 0) throw new FinanceError("No eligible orders for this merchant and currency");
      // Lock and re-check under the lock (an order may have been cancelled or drafted meanwhile).
      const locked = await tx.$queryRaw<{ id: string; codAmount: string; deliveryFee: string; merchantFinStatus: string; status: string }[]>`
        SELECT id, "codAmount"::text, "deliveryFee"::text, "merchantFinStatus", status FROM orders WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
      const ok = locked.filter((o) => o.merchantFinStatus === "ELIGIBLE" && o.status !== "CANCELLED");
      if (ok.length === 0) throw new FinanceError("No eligible orders for this merchant and currency");

      const code = await nextDocCode(tx, "ADV", "merchant_advances");
      const adv = await tx.merchantAdvance.create({
        data: { code, merchantId: merchant.id, currency: input.currency, grossCod: "0", fees: "0", netPayable: "0", createdById: actor.id },
        select: { id: true, code: true },
      });
      await tx.merchantAdvanceItem.createMany({ data: ok.map((o) => ({ advanceId: adv.id, orderId: o.id, codAmount: o.codAmount, deliveryFee: o.deliveryFee })) });
      merchantFinance.assert("ELIGIBLE", "IN_ADVANCE_DRAFT");
      await tx.order.updateMany({ where: { id: { in: ok.map((o) => o.id) } }, data: { merchantFinStatus: "IN_ADVANCE_DRAFT" } });
      await tx.orderEvent.createMany({ data: ok.map((o) => ({ orderId: o.id, type: "ADVANCE_DRAFTED", dimension: "finance", fromState: "ELIGIBLE", toState: "IN_ADVANCE_DRAFT", note: `Included in draft advance ${code}`, actorId: actor.id })) });
      const totals = await recalc(tx, adv.id, input.currency);
      await audit({ actorId: actor.id, action: "advance.draft", entityType: "MerchantAdvance", entityId: adv.id, after: { code, merchantId: merchant.id, currency: input.currency, orders: totals.count, gross: totals.gross.toStorage(), fees: totals.fees.toStorage() } }, tx);
      return { id: adv.id, code, orders: totals.count, gross: totals.gross.toStorage(), fees: totals.fees.toStorage(), net: totals.gross.minus(totals.fees).toStorage() };
    },
    { timeout: 60_000 },
  );
}

/** Takes one order out of its draft advance (the caller holds the order lock). */
export async function detachFromDraft(tx: DbTx, orderId: string, actorId: string, reason: string, toStatus: "ELIGIBLE" | "NOT_ELIGIBLE" = "ELIGIBLE") {
  const item = await tx.merchantAdvanceItem.findFirst({ where: { orderId, active: true, advance: { status: "DRAFT" } }, select: { id: true, advanceId: true } });
  if (!item) return null;
  const adv = await lockAdvance(tx, item.advanceId);
  await tx.merchantAdvanceItem.update({ where: { id: item.id }, data: { active: false } });
  await tx.order.update({ where: { id: orderId }, data: { merchantFinStatus: toStatus } });
  await tx.orderEvent.create({ data: { orderId, type: "ADVANCE_DRAFT_REMOVED", dimension: "finance", fromState: "IN_ADVANCE_DRAFT", toState: toStatus, note: `Removed from draft advance ${adv.code}: ${reason}`, actorId } });
  await recalc(tx, adv.id, adv.currency);
  return adv.code;
}

export const RemoveSchema = z.object({ orderIds: z.array(z.string().min(1)).min(1).max(2000), reason: z.string().trim().min(3, "Give a reason").max(300) });

export async function removeFromDraft(actor: Actor, advanceId: string, raw: z.input<typeof RemoveSchema>) {
  authorize(actor, "accounting.advances");
  const input = RemoveSchema.parse(raw);
  return db.$transaction(async (tx) => {
    const adv = await lockAdvance(tx, advanceId);
    if (adv.status !== "DRAFT") throw new FinanceError(`Advance ${adv.code} is ${adv.status.toLowerCase()} — only drafts can change`);
    let removed = 0;
    for (const orderId of [...new Set(input.orderIds)].sort()) {
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
      const item = await tx.merchantAdvanceItem.findFirst({ where: { advanceId, orderId, active: true }, select: { id: true } });
      if (!item) continue;
      await tx.merchantAdvanceItem.update({ where: { id: item.id }, data: { active: false } });
      await tx.order.update({ where: { id: orderId }, data: { merchantFinStatus: "ELIGIBLE" } });
      await tx.orderEvent.create({ data: { orderId, type: "ADVANCE_DRAFT_REMOVED", dimension: "finance", fromState: "IN_ADVANCE_DRAFT", toState: "ELIGIBLE", note: `Removed from draft advance ${adv.code}: ${input.reason}`, actorId: actor.id } });
      removed++;
    }
    const totals = await recalc(tx, advanceId, adv.currency);
    await audit({ actorId: actor.id, action: "advance.draft.remove", entityType: "MerchantAdvance", entityId: advanceId, after: { removed, remaining: totals.count, reason: input.reason } }, tx);
    return { removed, remaining: totals.count };
  });
}

/** Discards a draft: nothing was posted, so nothing is reversed; its orders become eligible again. */
export async function discardDraft(actor: Actor, advanceId: string, reason: string) {
  authorize(actor, "accounting.advances");
  if (!reason || reason.trim().length < 3) throw new FinanceError("Give a reason");
  return db.$transaction(async (tx) => {
    const adv = await lockAdvance(tx, advanceId);
    if (adv.status !== "DRAFT") throw new FinanceError(`Advance ${adv.code} is ${adv.status.toLowerCase()} — only drafts can be discarded`);
    const items = await tx.merchantAdvanceItem.findMany({ where: { advanceId, active: true }, select: { orderId: true }, orderBy: { orderId: "asc" } });
    await tx.merchantAdvance.update({ where: { id: advanceId }, data: { status: "VOIDED", voidedAt: new Date(), voidReason: reason.trim(), version: { increment: 1 } } });
    await tx.merchantAdvanceItem.updateMany({ where: { advanceId, active: true }, data: { active: false } });
    const ids = items.map((i) => i.orderId);
    await tx.$queryRaw`SELECT id FROM orders WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
    await tx.order.updateMany({ where: { id: { in: ids }, merchantFinStatus: "IN_ADVANCE_DRAFT" }, data: { merchantFinStatus: "ELIGIBLE" } });
    await tx.orderEvent.createMany({ data: ids.map((orderId) => ({ orderId, type: "ADVANCE_DRAFT_DISCARDED", dimension: "finance", fromState: "IN_ADVANCE_DRAFT", toState: "ELIGIBLE", note: `Draft advance ${adv.code} discarded: ${reason.trim()}`, actorId: actor.id })) });
    await audit({ actorId: actor.id, action: "advance.draft.discard", entityType: "MerchantAdvance", entityId: advanceId, after: { code: adv.code, orders: ids.length, reason } }, tx);
    return { released: ids.length };
  });
}

export const ApproveSchema = z.object({
  /** Approved merchant adjustments to offset against this advance. */
  offsets: z.array(z.object({ adjustmentId: z.string().min(1), amount: z.string().trim().min(1) })).max(50).default([]),
});

/**
 * Approves a draft: posts Dr COD clearing (COD) · Cr merchant (COD − fee) ·
 * Cr delivery-fee revenue (fee), per order. Offsets are recorded as allocations
 * (the receivable was already posted when the adjustment was approved).
 * Refused while posting is disabled.
 */
export async function approveAdvance(actor: Actor, advanceId: string, raw: z.input<typeof ApproveSchema> = {}) {
  authorize(actor, "accounting.advances");
  assertPostingEnabled("Approving advances");
  const { offsets } = ApproveSchema.parse(raw);
  const policy = financePolicy();
  return db.$transaction(
    async (tx) => {
      const adv = await lockAdvance(tx, advanceId);
      if (adv.status !== "DRAFT") throw new FinanceError(`Advance ${adv.code} is already ${adv.status.toLowerCase()}`);
      const items = await tx.merchantAdvanceItem.findMany({ where: { advanceId, active: true }, select: { orderId: true, codAmount: true, deliveryFee: true }, orderBy: { orderId: "asc" } });
      if (items.length === 0) throw new FinanceError("The draft has no orders");
      const cur = adv.currency;
      const gross = Money.of(adv.grossCod, cur);
      const fees = Money.of(adv.fees, cur);

      // Validate offsets against approved, not fully offset adjustments of this merchant + currency.
      let offsetTotal = Money.zero(cur);
      const allocs: { adjustmentId: string; amount: Money; remaining: Money }[] = [];
      for (const o of offsets) {
        const amount = Money.parse(o.amount, cur);
        if (amount.isZero()) continue;
        const [adj] = await tx.$queryRaw<{ id: string; code: string; merchantId: string; currency: string; status: string; amount: string }[]>`
          SELECT id, code, "merchantId", currency, status, amount::text FROM financial_adjustments WHERE id = ${o.adjustmentId} FOR UPDATE`;
        if (!adj || adj.merchantId !== adv.merchantId || adj.currency !== cur) throw new FinanceError("An offset does not belong to this merchant and currency");
        if (!["APPROVED", "PARTIALLY_OFFSET"].includes(adj.status)) throw new FinanceError(`Adjustment ${adj.code} is not approved or already fully offset`);
        const owed = Money.of(adj.amount, cur);
        if (owed.isNegative()) throw new FinanceError(`Adjustment ${adj.code} is a credit to the merchant, not an amount to offset`);
        const used = await tx.adjustmentAllocation.aggregate({ where: { adjustmentId: adj.id }, _sum: { amount: true } });
        const remaining = owed.minus(Money.of(used._sum.amount?.toString() ?? "0", cur));
        if (remaining.minus(amount).isNegative()) throw new FinanceError(`Offset for ${adj.code} exceeds its remaining ${remaining.format()}`);
        offsetTotal = offsetTotal.plus(amount);
        allocs.push({ adjustmentId: adj.id, amount, remaining });
      }
      const net = gross.minus(fees).minus(offsetTotal);
      // OPEN_QUESTIONS #6 (proposed CARRY_FORWARD): offsets may reduce the advance to zero, never below.
      if (net.isNegative() && policy.negativeNet === "CARRY_FORWARD") throw new FinanceError(`Offsets exceed what is due (${gross.minus(fees).format()}). Reduce the offsets — the remainder stays owed by the merchant`);

      const merchant = await tx.merchant.findUniqueOrThrow({ where: { id: adv.merchantId }, select: { name: true } });
      const [clearing, merchantAcc, revenue] = await Promise.all([accounts.codClearing(tx, cur), accounts.merchant(tx, adv.merchantId, cur, merchant.name), accounts.feeRevenue(tx, cur)]);
      const lines: PostLine[] = [];
      for (const i of items) {
        const c = Money.of(i.codAmount.toString(), cur);
        const f = Money.of(i.deliveryFee.toString(), cur);
        if (!c.isZero()) lines.push({ accountId: clearing.id, amount: c.toStorage(), orderId: i.orderId });
        const due = c.minus(f);
        if (!due.isZero()) lines.push({ accountId: merchantAcc.id, amount: due.negate().toStorage(), orderId: i.orderId });
        if (!f.isZero()) lines.push({ accountId: revenue.id, amount: f.negate().toStorage(), orderId: i.orderId });
      }
      const journal = lines.length >= 2
        ? await postJournal({ idempotencyKey: `advance:${adv.id}:approve`, type: "ADVANCE_APPROVED", memo: `Advance ${adv.code} approved — ${merchant.name}`, postedById: actor.id, sourceType: "MerchantAdvance", sourceId: adv.id, lines }, tx)
        : null;
      if (!journal) throw new FinanceError("Nothing to post: every order in the draft has zero COD and zero fee");

      for (const a of allocs) {
        await tx.adjustmentAllocation.create({ data: { adjustmentId: a.adjustmentId, advanceId: adv.id, amount: a.amount.toStorage() } });
        await tx.financialAdjustment.update({ where: { id: a.adjustmentId }, data: { status: a.amount.equals(a.remaining) ? "FULLY_OFFSET" : "PARTIALLY_OFFSET" } });
      }
      const now = new Date();
      await tx.merchantAdvance.update({
        where: { id: adv.id },
        data: { status: net.isZero() ? "PAID" : "APPROVED", offsets: offsetTotal.toStorage(), netPayable: net.toStorage(), approvedById: actor.id, approvedAt: now, journalId: journal.journalId, version: { increment: 1 } },
      });
      const ids = items.map((i) => i.orderId);
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
      const finStatus = net.isZero() ? "ADVANCE_PAID" : "ADVANCE_APPROVED";
      await tx.order.updateMany({ where: { id: { in: ids }, merchantFinStatus: "IN_ADVANCE_DRAFT" }, data: { merchantFinStatus: finStatus } });
      await tx.orderEvent.createMany({ data: ids.map((orderId) => ({ orderId, type: "ADVANCE_APPROVED", dimension: "finance", fromState: "IN_ADVANCE_DRAFT", toState: finStatus, note: `Advance ${adv.code} approved`, actorId: actor.id })) });
      await audit({ actorId: actor.id, action: "advance.approve", entityType: "MerchantAdvance", entityId: adv.id, after: { code: adv.code, gross: gross.toStorage(), fees: fees.toStorage(), offsets: offsetTotal.toStorage(), net: net.toStorage(), journalId: journal.journalId } }, tx);
      return { journalId: journal.journalId, net: net.toStorage(), status: net.isZero() ? "PAID" : "APPROVED" };
    },
    { timeout: 60_000 },
  );
}

export const PaymentSchema = z.object({
  amount: z.string().trim().min(1, "Enter the amount paid"),
  method: z.enum(["CASH", "WHISH", "OMT", "BANK_TRANSFER"]),
  reference: z.string().trim().max(120).optional(),
  clientPaymentId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Invalid payment id"),
});

/**
 * Records money actually paid to the merchant: Dr merchant · Cr cash box / wallet.
 * Overpayment is refused; a retried request with the same payment id replays.
 * Refused while posting is disabled.
 */
export async function recordAdvancePayment(actor: Actor, advanceId: string, raw: z.input<typeof PaymentSchema>) {
  authorize(actor, "accounting.advances");
  assertPostingEnabled("Recording advance payments");
  const input = PaymentSchema.parse(raw);
  if (!financePolicy().paymentMethods.includes(input.method)) throw new FinanceError("This payment method is not accepted");
  const prior = await db.advancePayment.findUnique({ where: { clientPaymentId: input.clientPaymentId } });
  if (prior) {
    if (prior.advanceId !== advanceId) throw new FinanceError("This payment id was already used for another advance");
    return { paymentId: prior.id, replay: true };
  }
  return db.$transaction(async (tx) => {
    const adv = await lockAdvance(tx, advanceId);
    if (adv.status !== "APPROVED" && adv.status !== "PARTIALLY_PAID") throw new FinanceError(`Advance ${adv.code} is ${adv.status.toLowerCase().replaceAll("_", " ")} — payments are recorded on approved advances`);
    const cur = adv.currency;
    let amount: Money;
    try {
      amount = Money.parse(input.amount, cur);
    } catch (e) {
      throw new FinanceError(e instanceof InvalidAmountError ? e.message : "Enter a valid amount");
    }
    if (amount.isZero()) throw new FinanceError("The amount must be more than zero");
    const remaining = Money.of(adv.netPayable, cur).minus(Money.of(adv.paidAmount, cur));
    if (remaining.minus(amount).isNegative()) throw new FinanceError(`Overpayment refused: only ${remaining.format()} remains to be paid`);

    const merchant = await tx.merchant.findUniqueOrThrow({ where: { id: adv.merchantId }, select: { name: true } });
    const [merchantAcc, funds] = await Promise.all([accounts.merchant(tx, adv.merchantId, cur, merchant.name), accounts.funds(tx, input.method, cur)]);
    const journal = await postJournal({
      idempotencyKey: `payment:${input.clientPaymentId}`,
      type: "ADVANCE_PAYMENT",
      memo: `Payment on ${adv.code} — ${merchant.name}${input.reference ? ` (${input.reference})` : ""}`,
      postedById: actor.id,
      sourceType: "MerchantAdvance",
      sourceId: adv.id,
      lines: [{ accountId: merchantAcc.id, amount: amount.toStorage() }, { accountId: funds.id, amount: amount.negate().toStorage() }],
    }, tx);
    const payment = await tx.advancePayment.create({
      data: { clientPaymentId: input.clientPaymentId, advanceId: adv.id, amount: amount.toStorage(), method: input.method, reference: input.reference || null, paidById: actor.id, journalId: journal.journalId },
      select: { id: true },
    });
    const paid = Money.of(adv.paidAmount, cur).plus(amount);
    const full = paid.equals(Money.of(adv.netPayable, cur));
    await tx.merchantAdvance.update({ where: { id: adv.id }, data: { paidAmount: paid.toStorage(), status: full ? "PAID" : "PARTIALLY_PAID", version: { increment: 1 } } });
    if (full) {
      const ids = (await tx.merchantAdvanceItem.findMany({ where: { advanceId: adv.id, active: true }, select: { orderId: true } })).map((i) => i.orderId);
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
      // Orders cancelled meanwhile stay ADJUSTMENT_PENDING.
      await tx.order.updateMany({ where: { id: { in: ids }, merchantFinStatus: "ADVANCE_APPROVED" }, data: { merchantFinStatus: "ADVANCE_PAID" } });
    }
    await audit({ actorId: actor.id, action: "advance.payment", entityType: "MerchantAdvance", entityId: adv.id, after: { code: adv.code, amount: amount.toStorage(), method: input.method, reference: input.reference ?? null, paid: paid.toStorage(), journalId: journal.journalId } }, tx);
    return { paymentId: payment.id, replay: false, status: full ? "PAID" : "PARTIALLY_PAID" };
  });
}
