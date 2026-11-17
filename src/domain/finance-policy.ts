// Financial policies. Every value below is the RECOMMENDED DEFAULT from
// docs/OPEN_QUESTIONS.md #1–#8 — none has been confirmed by the business yet.
//
// Drafts and previews use these values only to show indicative numbers. Anything
// that posts to the ledger (approving / paying advances, confirming settlements,
// approving adjustments) is refused while posting is disabled, which it is until
// the policies are confirmed and FINANCE_POSTING_ENABLED=true is set on purpose.

export type PaymentMethod = "CASH" | "WHISH" | "OMT" | "BANK_TRANSFER";

export type FinancePolicy = {
  /** True only after the business confirms OPEN_QUESTIONS #1–#8. */
  confirmed: boolean;
  /** #1 — what a merchant owes back when an advanced order is cancelled. */
  cancellationAfterAdvance: "FEE_WAIVED" | "FEE_RETAINED";
  /** #2 — who pays the delivery fee: always deducted from the merchant. */
  feeChargedTo: "MERCHANT";
  /** #6 — net advance below zero: pay nothing, carry the remainder. */
  negativeNet: "CARRY_FORWARD";
  /** #7 — a settlement shortage stays as the driver's debt (write-off needs Super Admin). */
  shortage: "DRIVER_DEBT";
  /** #8 — accepted payment methods for advances. */
  paymentMethods: readonly PaymentMethod[];
};

export const PROPOSED_POLICY: FinancePolicy = {
  confirmed: false,
  cancellationAfterAdvance: "FEE_RETAINED",
  feeChargedTo: "MERCHANT",
  negativeNet: "CARRY_FORWARD",
  shortage: "DRIVER_DEBT",
  paymentMethods: ["CASH", "WHISH", "OMT", "BANK_TRANSFER"],
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Cash",
  WHISH: "Whish",
  OMT: "OMT",
  BANK_TRANSFER: "Bank transfer",
};

/** Open questions whose answers are required before money can be posted. */
export const BLOCKING_QUESTIONS = [
  { n: 1, topic: "What a merchant owes back when an advanced order is cancelled or returned (return / cancellation fee)" },
  { n: 2, topic: "Whether the delivery fee is always deducted from the merchant's COD" },
  { n: 3, topic: "Whether delivery fees vary by area as well as by merchant" },
  { n: 4, topic: "LBP orders and paying a USD order in LBP — whose exchange rate applies" },
  { n: 5, topic: "When merchants are paid (per pickup, daily, or on demand)" },
  { n: 6, topic: "What happens when offsets exceed new orders (negative net advance)" },
  { n: 7, topic: "How driver cash shortages are treated (debt, salary deduction or write-off)" },
  { n: 8, topic: "Payment methods (cash only, or also Whish / OMT / bank transfer)" },
  { n: 20, topic: "What the merchant is owed for a lost package, and whether the responsible person pays" },
] as const;
