import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import {
  ensureAccount,
  getAccountBalance,
  IdempotencyConflictError,
  ledgerIntegrity,
  LedgerError,
  postJournal,
  reverseJournal,
  UnbalancedJournalError,
} from "@/server/ledger/ledger";
import { makeMerchant, makeUser, resetDb } from "../helpers";

let actorId: string;
let merchantUsd: { id: string };
let clearingUsd: { id: string };
let feeRevenueUsd: { id: string };
let cashUsd: { id: string };
let clearingLbp: { id: string };

beforeEach(async () => {
  await resetDb();
  actorId = (await makeUser("ACCOUNTANT")).id;
  const merchant = await makeMerchant();
  merchantUsd = await ensureAccount({ type: "MERCHANT", ownerId: merchant.id, currency: "USD", name: "Merchant" });
  clearingUsd = await ensureAccount({ type: "COD_CLEARING", currency: "USD", name: "COD clearing" });
  feeRevenueUsd = await ensureAccount({ type: "REVENUE_DELIVERY", currency: "USD", name: "Fees" });
  cashUsd = await ensureAccount({ type: "CASHBOX", ownerId: "main", currency: "USD", name: "Main cashbox" });
  clearingLbp = await ensureAccount({ type: "COD_CLEARING", currency: "LBP", name: "COD clearing LBP" });
});

// The structural example from FINANCIAL_ACCOUNTING.md §5.1 — used purely to exercise
// the ledger mechanics, not as an implemented advance policy.
const approvalLines = () => [
  { accountId: clearingUsd.id, amount: "7000.00" },
  { accountId: merchantUsd.id, amount: "-6500.00" },
  { accountId: feeRevenueUsd.id, amount: "-500.00" },
];

describe("ledger posting", () => {
  it("posts a balanced journal and derives balances from lines", async () => {
    const r = await postJournal({ idempotencyKey: "t:1", type: "TEST", memo: "m", postedById: actorId, lines: approvalLines() });
    expect(r.replayed).toBe(false);
    expect((await getAccountBalance(merchantUsd.id)).toStorage()).toBe("-6500.00");
    expect((await getAccountBalance(clearingUsd.id)).toStorage()).toBe("7000.00");

    await postJournal({
      idempotencyKey: "t:2", type: "TEST", memo: "partial payment", postedById: actorId,
      lines: [{ accountId: merchantUsd.id, amount: "4000" }, { accountId: cashUsd.id, amount: "-4000" }],
    });
    expect((await getAccountBalance(merchantUsd.id)).toStorage()).toBe("-2500.00");
    expect((await ledgerIntegrity()).every((r) => r.balanced)).toBe(true);
  });

  it("rejects unbalanced journals before touching the database", async () => {
    await expect(
      postJournal({
        idempotencyKey: "t:unbalanced", type: "TEST", memo: "m", postedById: actorId,
        lines: [{ accountId: clearingUsd.id, amount: "100" }, { accountId: merchantUsd.id, amount: "-99.99" }],
      }),
    ).rejects.toBeInstanceOf(UnbalancedJournalError);
    expect(await db.journalEntry.count()).toBe(0);
  });

  it("never nets USD against LBP", async () => {
    await expect(
      postJournal({
        idempotencyKey: "t:fx", type: "TEST", memo: "m", postedById: actorId,
        lines: [{ accountId: clearingUsd.id, amount: "100" }, { accountId: clearingLbp.id, amount: "-100" }],
      }),
    ).rejects.toBeInstanceOf(UnbalancedJournalError);
  });

  it("rejects single-line, zero and sub-cent lines", async () => {
    const base = { type: "TEST", memo: "m", postedById: actorId };
    await expect(postJournal({ ...base, idempotencyKey: "a", lines: [{ accountId: cashUsd.id, amount: "1" }] })).rejects.toBeInstanceOf(LedgerError);
    await expect(
      postJournal({ ...base, idempotencyKey: "b", lines: [{ accountId: cashUsd.id, amount: "0" }, { accountId: merchantUsd.id, amount: "0" }] }),
    ).rejects.toBeInstanceOf(LedgerError);
    await expect(
      postJournal({ ...base, idempotencyKey: "c", lines: [{ accountId: cashUsd.id, amount: "0.001" }, { accountId: merchantUsd.id, amount: "-0.001" }] }),
    ).rejects.toBeInstanceOf(LedgerError);
  });
});

describe("idempotency", () => {
  it("replaying the same key returns the original journal without a second posting", async () => {
    const input = { idempotencyKey: "pay:abc", type: "TEST", memo: "m", postedById: actorId, lines: approvalLines() };
    const first = await postJournal(input);
    const second = await postJournal(input);
    expect(second).toEqual({ journalId: first.journalId, replayed: true });
    expect(await db.journalEntry.count()).toBe(1);
    expect(await db.ledgerLine.count()).toBe(3);
  });

  it("reusing a key for a different payload is a conflict", async () => {
    await postJournal({ idempotencyKey: "k", type: "TEST", memo: "m", postedById: actorId, lines: approvalLines() });
    await expect(
      postJournal({
        idempotencyKey: "k", type: "TEST", memo: "m", postedById: actorId,
        lines: [{ accountId: merchantUsd.id, amount: "1" }, { accountId: cashUsd.id, amount: "-1" }],
      }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it("concurrent duplicate requests create exactly one journal", async () => {
    const input = { idempotencyKey: "race", type: "TEST", memo: "m", postedById: actorId, lines: approvalLines() };
    const results = await Promise.all(Array.from({ length: 8 }, () => postJournal(input)));
    expect(new Set(results.map((r) => r.journalId)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(await db.journalEntry.count()).toBe(1);
    expect(await db.ledgerLine.count()).toBe(3);
  });
});

describe("immutability and reversals", () => {
  it("the database refuses UPDATE and DELETE on posted entries", async () => {
    const { journalId } = await postJournal({ idempotencyKey: "imm", type: "TEST", memo: "m", postedById: actorId, lines: approvalLines() });
    await expect(db.journalEntry.update({ where: { id: journalId }, data: { memo: "edited" } })).rejects.toThrow(/append-only/);
    await expect(db.ledgerLine.updateMany({ where: { journalId }, data: { amount: "1" } })).rejects.toThrow(/append-only/);
    await expect(db.ledgerLine.deleteMany({ where: { journalId } })).rejects.toThrow(/append-only/);
    await expect(db.journalEntry.delete({ where: { id: journalId } })).rejects.toThrow();
  });

  it("the database itself rejects an unbalanced journal at commit (bypassing the service)", async () => {
    await expect(
      db.$transaction(async (tx) => {
        await tx.journalEntry.create({
          data: {
            idempotencyKey: "raw", payloadHash: "x", type: "RAW", memo: "bypass", postedById: actorId,
            lines: { create: [{ accountId: cashUsd.id, currency: "USD", amount: "10" }, { accountId: merchantUsd.id, currency: "USD", amount: "-9" }] },
          },
        });
      }),
    ).rejects.toThrow(/unbalanced/);
    expect(await db.journalEntry.count()).toBe(0);
  });

  it("the database rejects a line whose currency differs from its account", async () => {
    await expect(
      db.$transaction(async (tx) => {
        await tx.journalEntry.create({
          data: {
            idempotencyKey: "raw2", payloadHash: "x", type: "RAW", memo: "bypass", postedById: actorId,
            lines: { create: [{ accountId: clearingLbp.id, currency: "USD", amount: "10" }, { accountId: merchantUsd.id, currency: "USD", amount: "-10" }] },
          },
        });
      }),
    ).rejects.toThrow(/does not match account currency/);
  });

  it("a reversal negates every line, can happen only once, and cannot itself be reversed", async () => {
    const { journalId } = await postJournal({ idempotencyKey: "orig", type: "TEST", memo: "m", postedById: actorId, lines: approvalLines() });
    const rev = await reverseJournal(journalId, { reason: "entered twice", postedById: actorId });
    expect(rev.replayed).toBe(false);
    expect((await getAccountBalance(merchantUsd.id)).isZero()).toBe(true);
    expect((await getAccountBalance(clearingUsd.id)).isZero()).toBe(true);

    const again = await reverseJournal(journalId, { reason: "again", postedById: actorId });
    expect(again).toEqual({ journalId: rev.journalId, replayed: true });
    expect(await db.journalEntry.count()).toBe(2);

    await expect(reverseJournal(rev.journalId, { reason: "undo", postedById: actorId })).rejects.toBeInstanceOf(LedgerError);
    await expect(reverseJournal(journalId, { reason: " ", postedById: actorId })).rejects.toBeInstanceOf(LedgerError);
  });
});
