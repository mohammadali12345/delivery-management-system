// Shared pieces of the finance services: the posting switch, document codes and
// ledger accounts.
import "server-only";
import type { Currency } from "@/generated/prisma/enums";
import { PROPOSED_POLICY, type FinancePolicy } from "@/domain/finance-policy";
import { BUSINESS_TZ } from "@/lib/utils";
import type { DbTx } from "@/server/db";
import { ensureAccount } from "@/server/ledger/ledger";

export class FinanceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FinanceError";
  }
}

/** Raised when a step would post money while posting is switched off. */
export class PostingDisabledError extends FinanceError {
  constructor(what: string) {
    super(`${what} is not enabled yet: the financial policies (open questions #1–#8 and #20) must be confirmed first`);
    this.name = "PostingDisabledError";
  }
}

/**
 * Posting money is off unless the deployment explicitly sets
 * FINANCE_POSTING_ENABLED=true (after the business confirms the policies).
 */
export function postingEnabled() {
  return process.env.FINANCE_POSTING_ENABLED === "true";
}

export function assertPostingEnabled(what: string) {
  if (!postingEnabled()) throw new PostingDisabledError(what);
}

/** The policy in force. Until confirmed this is the proposal, used for previews only. */
export function financePolicy(): FinancePolicy {
  return PROPOSED_POLICY;
}

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TZ });

/** Next document code (e.g. ADV-20261117-003), serialised per prefix and day. */
export async function nextDocCode(tx: DbTx, prefix: "ADV" | "ADJ" | "SET", table: "merchant_advances" | "financial_adjustments" | "driver_settlements") {
  const stem = `${prefix}-${dayKey.format(new Date()).replaceAll("-", "")}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${stem}))`;
  const [last] = await tx.$queryRawUnsafe<{ code: string }[]>(`SELECT code FROM ${table} WHERE code LIKE $1 ORDER BY code DESC LIMIT 1`, `${stem}-%`);
  const n = last ? Number(last.code.slice(stem.length + 1)) + 1 : 1;
  return `${stem}-${String(n).padStart(3, "0")}`;
}

export const accounts = {
  merchant: (tx: DbTx, merchantId: string, currency: Currency, name: string) => ensureAccount({ type: "MERCHANT", currency, ownerId: merchantId, name: `Merchant · ${name}` }, tx),
  driver: (tx: DbTx, driverId: string, currency: Currency, name: string) => ensureAccount({ type: "DRIVER", currency, ownerId: driverId, name: `Driver · ${name}` }, tx),
  codClearing: (tx: DbTx, currency: Currency) => ensureAccount({ type: "COD_CLEARING", currency, name: "COD clearing" }, tx),
  feeRevenue: (tx: DbTx, currency: Currency) => ensureAccount({ type: "REVENUE_DELIVERY", currency, name: "Delivery fee revenue" }, tx),
  returnRevenue: (tx: DbTx, currency: Currency) => ensureAccount({ type: "REVENUE_RETURN", currency, name: "Return fee revenue" }, tx),
  writeOff: (tx: DbTx, currency: Currency) => ensureAccount({ type: "WRITE_OFF", currency, name: "Write-offs" }, tx),
  /** Cash box for cash, one wallet account per transfer method. */
  funds: (tx: DbTx, method: string, currency: Currency) =>
    method === "CASH"
      ? ensureAccount({ type: "CASHBOX", currency, ownerId: "MAIN", name: "Main cash box" }, tx)
      : ensureAccount({ type: "WALLET", currency, ownerId: method, name: `Wallet · ${method}` }, tx),
};
