// Merchant financial adjustments: requests (records only) and approval (posts).
//
// A request never moves money. Approval needs a different person from the
// requester and posts Dr merchant / Cr counter-account (or the reverse for a
// credit); it is refused while posting is disabled. How much a cancellation or
// return costs the merchant is OPEN_QUESTIONS #1, so no adjustment is created
// automatically — accounting enters the amount.
import "server-only";
import { z } from "zod";
import type { AdjustmentType, Currency } from "@/generated/prisma/enums";
import { InvalidAmountError, Money } from "@/domain/money";
import { merchantFinance } from "@/domain/state/order-states";
import { authorize, ForbiddenError, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db, type DbTx } from "@/server/db";
import { postJournal } from "@/server/ledger/ledger";
import { accounts, assertPostingEnabled, FinanceError, financePolicy, nextDocCode } from "./common";

export const COUNTER_ACCOUNTS = {
  COD_CLEARING: "COD clearing (reverses advanced COD)",
  REVENUE_DELIVERY: "Delivery fee revenue",
  REVENUE_RETURN: "Return fee revenue",
  WRITE_OFF: "Write-off (expense)",
} as const;
export type CounterAccount = keyof typeof COUNTER_ACCOUNTS;

/** Counter-account each type posts against; manual types let accounting choose. */
const DEFAULT_COUNTER: Record<AdjustmentType, CounterAccount | null> = {
  CANCELLATION_REVERSAL: "COD_CLEARING",
  COD_DISCREPANCY: "COD_CLEARING",
  RETURN_FEE: "REVENUE_RETURN",
  MANUAL_CHARGE: null,
  MANUAL_CREDIT: null,
};

export const RequestAdjustmentSchema = z
  .object({
    merchantId: z.string().min(1, "Choose a merchant"),
    currency: z.enum(["USD", "LBP"]),
    type: z.enum(["CANCELLATION_REVERSAL", "RETURN_FEE", "COD_DISCREPANCY", "MANUAL_CHARGE", "MANUAL_CREDIT"]),
    /** Always entered as a positive amount; the type decides the direction. */
    amount: z.string().trim().min(1, "Enter the amount"),
    reason: z.string().trim().min(3, "Give a reason").max(500),
    orderId: z.string().optional(),
    counterAccount: z.enum(["COD_CLEARING", "REVENUE_DELIVERY", "REVENUE_RETURN", "WRITE_OFF"]).optional(),
  })
  .refine((v) => DEFAULT_COUNTER[v.type] !== null || !!v.counterAccount, { message: "Choose what the adjustment is posted against", path: ["counterAccount"] });

export async function requestAdjustment(actor: Actor, raw: z.input<typeof RequestAdjustmentSchema>) {
  authorize(actor, "accounting.advances");
  const input = RequestAdjustmentSchema.parse(raw);
  let magnitude: Money;
  try {
    magnitude = Money.parse(input.amount, input.currency);
  } catch (e) {
    throw new FinanceError(e instanceof InvalidAmountError ? e.message : "Enter a valid amount");
  }
  if (magnitude.isZero()) throw new FinanceError("The amount must be more than zero");
  // Credits reduce what the merchant owes; everything else is owed by the merchant.
  const amount = input.type === "MANUAL_CREDIT" ? magnitude.negate() : magnitude;
  const merchant = await db.merchant.findUnique({ where: { id: input.merchantId }, select: { id: true } });
  if (!merchant) throw new FinanceError("Merchant not found");
  if (input.orderId) {
    const o = await db.order.findUnique({ where: { id: input.orderId }, select: { merchantId: true, currency: true } });
    if (!o || o.merchantId !== merchant.id || o.currency !== input.currency) throw new FinanceError("The order does not belong to this merchant and currency");
  }
  const counter = input.counterAccount ?? DEFAULT_COUNTER[input.type]!;
  return db.$transaction(async (tx) => {
    const code = await nextDocCode(tx, "ADJ", "financial_adjustments");
    const adj = await tx.financialAdjustment.create({
      data: {
        code, merchantId: merchant.id, currency: input.currency, type: input.type, amount: amount.toStorage(), reason: input.reason,
        orderId: input.orderId || null, requestedById: actor.id,
        policy: { counterAccount: counter, proposedPolicy: { ...financePolicy() } },
      },
      select: { id: true, code: true },
    });
    await audit({ actorId: actor.id, action: "adjustment.request", entityType: "FinancialAdjustment", entityId: adj.id, after: { code, type: input.type, amount: amount.toStorage(), currency: input.currency, orderId: input.orderId ?? null, reason: input.reason } }, tx);
    return adj;
  });
}

async function lockAdjustment(tx: DbTx, id: string) {
  const [a] = await tx.$queryRaw<{ id: string; code: string; status: string; merchantId: string; currency: Currency; amount: string; type: AdjustmentType; requestedById: string; orderId: string | null; policy: { counterAccount?: CounterAccount } | null }[]>`
    SELECT id, code, status, "merchantId", currency, amount::text, type, "requestedById", "orderId", policy FROM financial_adjustments WHERE id = ${id} FOR UPDATE`;
  if (!a) throw new FinanceError("Adjustment not found");
  return a;
}

/** Approver must differ from the requester (separation of duties). */
function assertApprover(actor: Actor, requestedById: string) {
  authorize(actor, "accounting.adjustments.approve");
  if (actor.id === requestedById) throw new ForbiddenError("accounting.adjustments.approve (cannot approve your own request)");
}

export async function approveAdjustment(actor: Actor, id: string, note?: string) {
  const pre = await db.financialAdjustment.findUnique({ where: { id }, select: { requestedById: true } });
  if (!pre) throw new FinanceError("Adjustment not found");
  assertApprover(actor, pre.requestedById);
  assertPostingEnabled("Approving financial adjustments");
  return db.$transaction(async (tx) => {
    const a = await lockAdjustment(tx, id);
    if (a.status !== "PENDING_APPROVAL") throw new FinanceError(`Adjustment ${a.code} is already ${a.status.toLowerCase().replaceAll("_", " ")}`);
    const cur = a.currency;
    const amount = Money.of(a.amount, cur);
    const merchant = await tx.merchant.findUniqueOrThrow({ where: { id: a.merchantId }, select: { name: true } });
    const counterKey = a.policy?.counterAccount ?? DEFAULT_COUNTER[a.type] ?? "WRITE_OFF";
    const counter =
      counterKey === "COD_CLEARING" ? await accounts.codClearing(tx, cur)
      : counterKey === "REVENUE_DELIVERY" ? await accounts.feeRevenue(tx, cur)
      : counterKey === "REVENUE_RETURN" ? await accounts.returnRevenue(tx, cur)
      : await accounts.writeOff(tx, cur);
    const merchantAcc = await accounts.merchant(tx, a.merchantId, cur, merchant.name);
    // Positive: the merchant owes us (Dr merchant). Negative: we owe the merchant (Cr merchant).
    const journal = await postJournal({
      idempotencyKey: `adjustment:${a.id}:approve`,
      type: "ADJUSTMENT",
      memo: `${a.code} ${a.type.toLowerCase().replaceAll("_", " ")} — ${merchant.name}`,
      postedById: actor.id,
      sourceType: "FinancialAdjustment",
      sourceId: a.id,
      lines: [
        { accountId: merchantAcc.id, amount: amount.toStorage(), orderId: a.orderId },
        { accountId: counter.id, amount: amount.negate().toStorage(), orderId: a.orderId },
      ],
    }, tx);
    await tx.financialAdjustment.update({ where: { id }, data: { status: "APPROVED", decidedById: actor.id, decidedAt: new Date(), decisionNote: note || null, journalId: journal.journalId } });
    if (a.orderId) {
      const [o] = await tx.$queryRaw<{ merchantFinStatus: string }[]>`SELECT "merchantFinStatus" FROM orders WHERE id = ${a.orderId} FOR UPDATE`;
      if (o?.merchantFinStatus === "ADJUSTMENT_PENDING") {
        merchantFinance.assert("ADJUSTMENT_PENDING", "ADJUSTED");
        await tx.order.update({ where: { id: a.orderId }, data: { merchantFinStatus: "ADJUSTED" } });
        await tx.orderEvent.create({ data: { orderId: a.orderId, type: "ADJUSTED", dimension: "finance", fromState: "ADJUSTMENT_PENDING", toState: "ADJUSTED", note: `Adjustment ${a.code} approved`, actorId: actor.id } });
      }
    }
    await audit({ actorId: actor.id, action: "adjustment.approve", entityType: "FinancialAdjustment", entityId: id, after: { code: a.code, amount: a.amount, journalId: journal.journalId, note: note ?? null } }, tx);
    return { journalId: journal.journalId };
  });
}

export async function rejectAdjustment(actor: Actor, id: string, note: string) {
  const pre = await db.financialAdjustment.findUnique({ where: { id }, select: { requestedById: true } });
  if (!pre) throw new FinanceError("Adjustment not found");
  assertApprover(actor, pre.requestedById);
  if (!note || note.trim().length < 3) throw new FinanceError("Give a reason");
  return db.$transaction(async (tx) => {
    const a = await lockAdjustment(tx, id);
    if (a.status !== "PENDING_APPROVAL") throw new FinanceError(`Adjustment ${a.code} is already ${a.status.toLowerCase().replaceAll("_", " ")}`);
    await tx.financialAdjustment.update({ where: { id }, data: { status: "REJECTED", decidedById: actor.id, decidedAt: new Date(), decisionNote: note.trim() } });
    await audit({ actorId: actor.id, action: "adjustment.reject", entityType: "FinancialAdjustment", entityId: id, after: { code: a.code, note } }, tx);
  });
}
