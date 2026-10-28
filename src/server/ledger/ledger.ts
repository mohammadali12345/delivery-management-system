// Double-entry ledger — the only code path that writes journal_entries / ledger_lines.
// Guarantees (app level, then re-checked by the database at COMMIT):
//   • every journal has ≥ 2 non-zero lines that sum to zero per currency
//   • a line's currency equals its account's currency
//   • one idempotency key = one journal (replays return the original, conflicts throw)
//   • posted journals are immutable; corrections are reversal journals
// See docs/FINANCIAL_ACCOUNTING.md.
import { createHash } from "node:crypto";
import type { AccountType, Currency } from "@/generated/prisma/enums";
import { Money, toDecimal, type DecimalValue } from "@/domain/money";
import { db, type DbTx } from "@/server/db";

export class LedgerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LedgerError";
  }
}
export class UnbalancedJournalError extends LedgerError {}
export class IdempotencyConflictError extends LedgerError {}

export type PostLine = { accountId: string; amount: string | DecimalValue; orderId?: string | null };

export type PostJournalInput = {
  idempotencyKey: string;
  type: string;
  memo: string;
  postedById: string;
  lines: PostLine[];
  sourceType?: string;
  sourceId?: string;
  fxRate?: string;
};

export type PostResult = { journalId: string; replayed: boolean };

function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && "code" in e && (e as { code: unknown }).code === "P2002";
}

function payloadHash(input: PostJournalInput): string {
  const canonical = {
    type: input.type,
    sourceType: input.sourceType ?? null,
    sourceId: input.sourceId ?? null,
    fxRate: input.fxRate ?? null,
    lines: input.lines
      .map((l) => ({ a: l.accountId, v: toDecimal(l.amount).toFixed(2), o: l.orderId ?? null }))
      .sort((x, y) => (x.a + x.v + x.o).localeCompare(y.a + y.v + y.o)),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

async function validate(tx: DbTx, input: PostJournalInput) {
  if (!input.idempotencyKey.trim()) throw new LedgerError("Idempotency key is required");
  if (input.lines.length < 2) throw new UnbalancedJournalError("A journal needs at least two lines");

  const accountIds = [...new Set(input.lines.map((l) => l.accountId))];
  const accounts = await tx.account.findMany({ where: { id: { in: accountIds } }, select: { id: true, currency: true } });
  const currencyOf = new Map(accounts.map((a) => [a.id, a.currency]));

  const totals = new Map<Currency, Money>();
  const lines = input.lines.map((l) => {
    const currency = currencyOf.get(l.accountId);
    if (!currency) throw new LedgerError(`Unknown account ${l.accountId}`);
    const amount = toDecimal(l.amount);
    if (amount.isZero()) throw new LedgerError("Ledger lines cannot be zero");
    if (amount.decimalPlaces() > 2) throw new LedgerError("Ledger amounts have at most 2 decimal places");
    const money = Money.of(amount, currency);
    totals.set(currency, (totals.get(currency) ?? Money.zero(currency)).plus(money));
    return { accountId: l.accountId, currency, amount: money.toStorage(), orderId: l.orderId ?? null };
  });

  for (const [currency, total] of totals) {
    if (!total.isZero()) throw new UnbalancedJournalError(`Journal is unbalanced in ${currency} by ${total.toStorage()}`);
  }
  return lines;
}

async function findExisting(tx: DbTx, key: string, hash: string): Promise<PostResult | null> {
  const existing = await tx.journalEntry.findUnique({ where: { idempotencyKey: key }, select: { id: true, payloadHash: true } });
  if (!existing) return null;
  if (existing.payloadHash !== hash) {
    throw new IdempotencyConflictError(`Idempotency key "${key}" was already used for a different journal`);
  }
  return { journalId: existing.id, replayed: true };
}

async function insert(tx: DbTx, input: PostJournalInput, extra: { reversesId?: string } = {}): Promise<PostResult> {
  const hash = payloadHash(input);
  const replay = await findExisting(tx, input.idempotencyKey, hash);
  if (replay) return replay;

  const lines = await validate(tx, input);
  const journal = await tx.journalEntry.create({
    data: {
      idempotencyKey: input.idempotencyKey,
      payloadHash: hash,
      type: input.type,
      memo: input.memo,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      fxRate: input.fxRate,
      postedById: input.postedById,
      reversesId: extra.reversesId,
      lines: { create: lines },
    },
    select: { id: true },
  });
  return { journalId: journal.id, replayed: false };
}

/**
 * Posts a balanced journal.
 * Without `tx` it runs in its own transaction and resolves concurrent duplicates by
 * returning the winner. With `tx`, the caller must already hold a lock on the
 * business record being posted (so duplicates cannot race), and errors propagate.
 */
export async function postJournal(input: PostJournalInput, tx?: DbTx): Promise<PostResult> {
  if (tx) return insert(tx, input);
  try {
    return await db.$transaction((t) => insert(t, input));
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const winner = await findExisting(db, input.idempotencyKey, payloadHash(input));
    if (winner) return winner;
    throw e;
  }
}

/** Posts the exact negation of a journal. A journal can be reversed once; reversals cannot be reversed. */
export async function reverseJournal(
  journalId: string,
  opts: { reason: string; postedById: string },
): Promise<PostResult> {
  if (!opts.reason.trim()) throw new LedgerError("A reversal needs a reason");
  const original = await db.journalEntry.findUnique({ where: { id: journalId }, include: { lines: true } });
  if (!original) throw new LedgerError(`Journal ${journalId} not found`);
  if (original.reversesId) throw new LedgerError("A reversal journal cannot itself be reversed");

  const input: PostJournalInput = {
    idempotencyKey: `reversal:${original.id}`,
    type: "REVERSAL",
    memo: `Reversal of ${original.type}: ${opts.reason}`,
    postedById: opts.postedById,
    sourceType: "JournalEntry",
    sourceId: original.id,
    fxRate: original.fxRate?.toString(),
    lines: original.lines.map((l) => ({
      accountId: l.accountId,
      amount: toDecimal(l.amount.toString()).negated(),
      orderId: l.orderId,
    })),
  };
  try {
    return await db.$transaction((t) => insert(t, input, { reversesId: original.id }));
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const winner = await findExisting(db, input.idempotencyKey, payloadHash(input));
    if (winner) return winner;
    throw e;
  }
}

export function accountCode(type: AccountType, currency: Currency, ownerId?: string | null) {
  return ownerId ? `${type}:${ownerId}:${currency}` : `${type}:${currency}`;
}

/** Returns the account for (type, owner, currency), creating it on first use. */
export async function ensureAccount(
  params: { type: AccountType; currency: Currency; ownerId?: string | null; name: string },
  tx: DbTx = db,
) {
  const code = accountCode(params.type, params.currency, params.ownerId);
  return tx.account.upsert({
    where: { code },
    update: {},
    create: { code, type: params.type, currency: params.currency, ownerId: params.ownerId ?? null, name: params.name },
  });
}

/** Balance = Σ lines (debit positive). Never stored; always derived from the ledger. */
export async function getAccountBalance(accountId: string, tx: DbTx = db): Promise<Money> {
  const account = await tx.account.findUniqueOrThrow({ where: { id: accountId }, select: { currency: true } });
  const agg = await tx.ledgerLine.aggregate({ where: { accountId }, _sum: { amount: true } });
  return Money.of(agg._sum.amount?.toString() ?? "0", account.currency);
}

/** Global integrity check: Σ of every line per currency must be zero. */
export async function ledgerIntegrity(tx: DbTx = db) {
  const rows = await tx.ledgerLine.groupBy({ by: ["currency"], _sum: { amount: true }, _count: true });
  return rows.map((r) => ({
    currency: r.currency,
    lines: r._count,
    total: r._sum.amount?.toString() ?? "0",
    balanced: toDecimal(r._sum.amount?.toString() ?? "0").isZero(),
  }));
}
