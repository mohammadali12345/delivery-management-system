// Waybill display formatting. Presentation only: amounts come from formatMoney
// (domain/money), so rounding and grouping are unchanged. USD and LBP are never
// combined; lists are always shown USD first.
import { formatMoney, type Currency } from "@/domain/money";

/** "USD 5.00", "LBP 75,000", negative as "USD −5.00". */
export function fmtMoney(amount: string | number | { toString(): string }, currency: Currency): string {
  const text = formatMoney(amount.toString(), currency);
  const negative = text.startsWith("−");
  const core = text.replace("−", "").replace("$", "").replace(" LBP", "");
  return `${currency} ${negative ? "−" : ""}${core}`;
}

/** The parts of a formatted amount, for components that style the code and the figure separately. */
export function moneyParts(amount: string | number | { toString(): string }, currency: Currency) {
  const text = formatMoney(amount.toString(), currency);
  return { negative: text.startsWith("−"), figure: text.replace("−", "").replace("$", "").replace(" LBP", "") };
}

const ORDER: Record<Currency, number> = { USD: 0, LBP: 1 };
/** Sort any per-currency list so USD always comes before LBP. */
export function usdFirst<T extends { currency: Currency }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => ORDER[a.currency] - ORDER[b.currency]);
}

/** "1 package" / "3 packages". */
export function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** Audit action codes ("order.create", "delivery.correct") as readable labels. */
const VERB: Record<string, string> = {
  create: "created", update: "edited", edit: "edited", void: "voided", cancel: "cancelled", delete: "deleted",
  approve: "approved", reject: "rejected", correct: "corrected", resolve: "resolved", restore: "restored",
  validate: "validated", assign: "assigned", close: "closed", open: "opened", post: "posted", reverse: "reversed",
  confirm: "confirmed", pay: "paid", found: "marked found", lost: "declared lost", undo: "undone", import: "imported",
};
export function auditLabel(action: string): string {
  const parts = action.split(/[._]/).filter(Boolean);
  if (parts.length === 0) return action;
  const verb = parts.at(-1)!;
  const subject = parts.slice(0, -1).join(" ");
  const done = VERB[verb];
  if (!done) return (parts.join(" ").charAt(0).toUpperCase() + parts.join(" ").slice(1)).replace(/\s+/g, " ");
  const s = subject || "record";
  return `${s.charAt(0).toUpperCase()}${s.slice(1)} ${done}`;
}
