// Merchant statements and finance reconciliation, computed from the ledger only.
import "server-only";
import type { Currency } from "@/generated/prisma/enums";
import { Money } from "@/domain/money";
import { db } from "@/server/db";
import { accountCode, ledgerIntegrity } from "@/server/ledger/ledger";

export type StatementLine = {
  id: string;
  at: Date;
  type: string;
  memo: string;
  reference: string | null;
  orderTracking: string | null;
  /** Merchant-facing direction: what the company owes the merchant increases with credits. */
  debit: Money;
  credit: Money;
  /** Running balance, positive = the company owes the merchant. */
  balance: Money;
};

/**
 * Statement of one merchant in one currency for a period: opening balance, every
 * ledger line on the merchant's account, running balance, closing balance.
 * The merchant account is a liability: a credit means the company owes more.
 */
export async function merchantStatement(merchantId: string, currency: Currency, from?: Date, to?: Date) {
  const account = await db.account.findUnique({ where: { code: accountCode("MERCHANT", currency, merchantId) }, select: { id: true } });
  const zero = Money.zero(currency);
  if (!account) return { currency, opening: zero, closing: zero, lines: [] as StatementLine[], hasAccount: false };
  const [before, rows] = await Promise.all([
    from ? db.ledgerLine.aggregate({ where: { accountId: account.id, createdAt: { lt: from } }, _sum: { amount: true } }) : Promise.resolve({ _sum: { amount: null } }),
    db.ledgerLine.findMany({
      where: { accountId: account.id, createdAt: { gte: from, lte: to } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: { journal: { select: { type: true, memo: true, sourceType: true, sourceId: true } }, order: { select: { trackingCode: true } } },
      take: 5000,
    }),
  ]);
  // Ledger sign: debit positive. Owed-to-merchant = −(ledger balance).
  const opening = Money.of(before._sum.amount?.toString() ?? "0", currency).negate();
  let running = opening;
  const lines: StatementLine[] = rows.map((l) => {
    const amt = Money.of(l.amount.toString(), currency);
    const owedChange = amt.negate();
    running = running.plus(owedChange);
    return {
      id: l.id,
      at: l.createdAt,
      type: l.journal.type,
      memo: l.journal.memo,
      reference: l.journal.sourceType && l.journal.sourceId ? `${l.journal.sourceType}:${l.journal.sourceId}` : null,
      orderTracking: l.order?.trackingCode ?? null,
      debit: owedChange.isNegative() ? owedChange.negate() : zero,
      credit: owedChange.isNegative() ? zero : owedChange,
      balance: running,
    };
  });
  return { currency, opening, closing: running, lines, hasAccount: true };
}

/** Balances owed to (positive) or by (negative) each merchant, per currency, from the ledger. */
export async function merchantBalances() {
  const rows = await db.ledgerLine.groupBy({ by: ["accountId"], where: { account: { type: "MERCHANT" } }, _sum: { amount: true } });
  const accounts = await db.account.findMany({ where: { id: { in: rows.map((r) => r.accountId) } }, select: { id: true, ownerId: true, currency: true } });
  return rows.map((r) => {
    const a = accounts.find((x) => x.id === r.accountId)!;
    return { merchantId: a.ownerId!, currency: a.currency, owed: Money.of(r._sum.amount?.toString() ?? "0", a.currency).negate() };
  });
}

/** Cash each driver owes (positive) per currency, from the ledger (shortages carried). */
export async function driverBalances() {
  const rows = await db.ledgerLine.groupBy({ by: ["accountId"], where: { account: { type: "DRIVER" } }, _sum: { amount: true } });
  const accounts = await db.account.findMany({ where: { id: { in: rows.map((r) => r.accountId) } }, select: { id: true, ownerId: true, currency: true } });
  return rows.map((r) => {
    const a = accounts.find((x) => x.id === r.accountId)!;
    return { driverId: a.ownerId!, currency: a.currency, owes: Money.of(r._sum.amount?.toString() ?? "0", a.currency) };
  });
}

/**
 * Automated reconciliation (docs/FINANCIAL_ACCOUNTING.md §9). Each failing check
 * is reported, never auto-corrected.
 */
export async function financeChecks() {
  const [ledger, paidMismatch, overAllocated, confirmedWithoutJournal, approvedWithoutJournal] = await Promise.all([
    ledgerIntegrity(),
    db.$queryRaw<{ code: string }[]>`
      SELECT a.code FROM merchant_advances a
        LEFT JOIN (SELECT "advanceId", SUM(amount) s FROM advance_payments GROUP BY 1) p ON p."advanceId" = a.id
       WHERE a."paidAmount" <> COALESCE(p.s, 0) OR a."paidAmount" > GREATEST(a."netPayable", 0)`,
    db.$queryRaw<{ code: string }[]>`
      SELECT f.code FROM financial_adjustments f JOIN adjustment_allocations x ON x."adjustmentId" = f.id
       GROUP BY f.id, f.code, f.amount HAVING SUM(x.amount) > ABS(f.amount)`,
    db.driverSettlement.count({ where: { status: "CONFIRMED", journalId: null } }),
    db.merchantAdvance.count({ where: { status: { in: ["APPROVED", "PARTIALLY_PAID", "PAID"] }, journalId: null } }),
  ]);
  const checks = [
    { key: "ledger", label: "Every journal balances per currency", ok: ledger.every((l) => l.balanced), detail: ledger.filter((l) => !l.balanced).map((l) => `${l.currency} off by ${l.total}`).join(", ") },
    { key: "payments", label: "Advance payments match the amount paid and never exceed the net", ok: paidMismatch.length === 0, detail: paidMismatch.map((p) => p.code).join(", ") },
    { key: "allocations", label: "Offsets never exceed their adjustment", ok: overAllocated.length === 0, detail: overAllocated.map((p) => p.code).join(", ") },
    { key: "journals", label: "Approved advances and confirmed settlements have their journal", ok: confirmedWithoutJournal + approvedWithoutJournal === 0, detail: "" },
  ];
  return { ok: checks.every((c) => c.ok), checks, ledger };
}
