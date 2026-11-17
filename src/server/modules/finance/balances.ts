// Payments that settle a carried balance outside an advance or a settlement.
//
//   Driver repayment   — a driver hands over cash to clear a shortage carried on
//                        their account:            Dr cash box / wallet · Cr driver
//   Merchant repayment — a merchant pays back what they owe (e.g. cancellations
//                        after an advance):        Dr cash box / wallet · Cr merchant
//   Merchant payout    — the company pays a merchant credit that is not part of an
//                        advance (e.g. an approved credit adjustment):
//                                                  Dr merchant · Cr cash box / wallet
//
// Each payment can only REDUCE an existing balance, never create a new one, so a
// mistyped amount cannot turn into a debt. A retried request with the same payment
// id replays (idempotency key), and every posting is refused while posting is
// disabled. Nothing here decides a policy: what is owed comes from the ledger.
import "server-only";
import { z } from "zod";
import type { Currency } from "@/generated/prisma/enums";
import { InvalidAmountError, Money } from "@/domain/money";
import { authorize, type Actor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { db, type DbTx } from "@/server/db";
import { accountCode, postJournal } from "@/server/ledger/ledger";
import { accounts, assertPostingEnabled, FinanceError, financePolicy } from "./common";

export const BalancePaymentSchema = z.object({
  kind: z.enum(["DRIVER_REPAYMENT", "MERCHANT_REPAYMENT", "MERCHANT_PAYOUT"]),
  partyId: z.string().min(1),
  currency: z.enum(["USD", "LBP"]),
  amount: z.string().trim().min(1, "Enter the amount"),
  method: z.enum(["CASH", "WHISH", "OMT", "BANK_TRANSFER"]),
  reference: z.string().trim().max(120).optional(),
  note: z.string().trim().min(3, "Add a short note (what this payment is for)").max(500),
  clientPaymentId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Invalid payment id"),
});
export type BalancePaymentInput = z.input<typeof BalancePaymentSchema>;

const LABEL = { DRIVER_REPAYMENT: "Driver repayment", MERCHANT_REPAYMENT: "Merchant repayment", MERCHANT_PAYOUT: "Payment to merchant" } as const;

/** Ledger balance of an account (debit positive), read inside the transaction after locking it. */
async function lockedBalance(tx: DbTx, accountId: string, currency: Currency) {
  await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${accountId} FOR UPDATE`;
  const r = await tx.ledgerLine.aggregate({ where: { accountId }, _sum: { amount: true } });
  return Money.of(r._sum.amount?.toString() ?? "0", currency);
}

/** Approved advances not yet fully paid: that part of a merchant's credit is paid through the advance, not here. */
async function unpaidAdvances(tx: DbTx, merchantId: string, currency: Currency) {
  const rows = await tx.merchantAdvance.findMany({ where: { merchantId, currency, status: { in: ["APPROVED", "PARTIALLY_PAID"] } }, select: { netPayable: true, paidAmount: true } });
  return Money.sum(rows.map((r) => Money.of(r.netPayable.toString(), currency).minus(Money.of(r.paidAmount.toString(), currency))), currency);
}

/** What can be paid now for each kind (positive), computed from the ledger. Used for display and as the limit. */
export async function balanceLimit(tx: DbTx, kind: BalancePaymentInput["kind"], partyId: string, currency: Currency, lock = false) {
  const type = kind === "DRIVER_REPAYMENT" ? "DRIVER" : "MERCHANT";
  const acc = await tx.account.findUnique({ where: { code: accountCode(type, currency, partyId) }, select: { id: true } });
  if (!acc) return { accountId: null, limit: Money.zero(currency) };
  const bal = lock ? await lockedBalance(tx, acc.id, currency) : Money.of((await tx.ledgerLine.aggregate({ where: { accountId: acc.id }, _sum: { amount: true } }))._sum.amount?.toString() ?? "0", currency);
  // Driver / merchant accounts: debit balance = they owe the company; credit balance = the company owes them.
  if (kind === "DRIVER_REPAYMENT" || kind === "MERCHANT_REPAYMENT") return { accountId: acc.id, limit: bal.isNegative() ? Money.zero(currency) : bal };
  const owed = bal.negate().minus(await unpaidAdvances(tx, partyId, currency));
  return { accountId: acc.id, limit: owed.isNegative() ? Money.zero(currency) : owed };
}

export async function recordBalancePayment(actor: Actor, raw: BalancePaymentInput) {
  const input = BalancePaymentSchema.parse(raw);
  authorize(actor, input.kind === "DRIVER_REPAYMENT" ? "accounting.settlements" : "accounting.advances");
  assertPostingEnabled(`Recording a ${LABEL[input.kind].toLowerCase()}`);
  if (!financePolicy().paymentMethods.includes(input.method)) throw new FinanceError("This payment method is not accepted");
  let amount: Money;
  try {
    amount = Money.parse(input.amount, input.currency);
  } catch (e) {
    throw new FinanceError(e instanceof InvalidAmountError ? e.message : "Enter a valid amount");
  }
  if (amount.isZero() || amount.isNegative()) throw new FinanceError("The amount must be more than zero");

  const key = `balance-payment:${input.clientPaymentId}`;
  const prior = await db.journalEntry.findUnique({ where: { idempotencyKey: key }, select: { id: true, sourceId: true, type: true } });
  if (prior) {
    if (prior.sourceId !== input.partyId || prior.type !== input.kind) throw new FinanceError("This payment id was already used for another payment");
    return { journalId: prior.id, replay: true };
  }

  const party = input.kind === "DRIVER_REPAYMENT"
    ? await db.user.findUnique({ where: { id: input.partyId }, select: { name: true, role: true } }).then((u) => (u?.role === "DRIVER" ? u : null))
    : await db.merchant.findUnique({ where: { id: input.partyId }, select: { name: true } });
  if (!party) throw new FinanceError(input.kind === "DRIVER_REPAYMENT" ? "Driver not found" : "Merchant not found");

  return db.$transaction(async (tx) => {
    const { accountId, limit } = await balanceLimit(tx, input.kind, input.partyId, input.currency, true);
    if (!accountId || limit.isZero()) {
      throw new FinanceError(
        input.kind === "DRIVER_REPAYMENT" ? `${party.name} owes nothing in ${input.currency}`
        : input.kind === "MERCHANT_REPAYMENT" ? `${party.name} owes nothing in ${input.currency}`
        : `Nothing is owed to ${party.name} in ${input.currency} outside approved advances (pay those from the advance)`,
      );
    }
    if (limit.minus(amount).isNegative()) throw new FinanceError(`Too much: at most ${limit.format()} can be recorded — a payment can only reduce the balance`);
    const funds = await accounts.funds(tx, input.method, input.currency);
    const toCompany = input.kind !== "MERCHANT_PAYOUT";
    const journal = await postJournal({
      idempotencyKey: key,
      type: input.kind,
      // Merchant statements show the memo to the merchant: the internal note stays in the audit log.
      memo: `${LABEL[input.kind]} — ${party.name}${input.reference ? ` (${input.reference})` : ""}${input.kind === "DRIVER_REPAYMENT" ? `: ${input.note}` : ""}`,
      postedById: actor.id,
      sourceType: input.kind === "DRIVER_REPAYMENT" ? "Driver" : "Merchant",
      sourceId: input.partyId,
      lines: toCompany
        ? [{ accountId: funds.id, amount: amount.toStorage() }, { accountId, amount: amount.negate().toStorage() }]
        : [{ accountId, amount: amount.toStorage() }, { accountId: funds.id, amount: amount.negate().toStorage() }],
    }, tx);
    await audit({ actorId: actor.id, action: `balance.${input.kind.toLowerCase()}`, entityType: input.kind === "DRIVER_REPAYMENT" ? "User" : "Merchant", entityId: input.partyId, after: { amount: amount.toStorage(), currency: input.currency, method: input.method, reference: input.reference ?? null, note: input.note, journalId: journal.journalId, remaining: limit.minus(amount).toStorage() } }, tx);
    return { journalId: journal.journalId, replay: false, remaining: limit.minus(amount).toStorage() };
  });
}
