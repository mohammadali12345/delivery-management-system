// Money: decimal-safe, currency-pure. USD and LBP can never be combined implicitly.
import Decimal from "decimal.js";

export type Currency = "USD" | "LBP";
export const CURRENCIES: readonly Currency[] = ["USD", "LBP"] as const;

/** Display / input precision. Storage is always NUMERIC(18,2). */
export const CURRENCY_DP: Record<Currency, number> = { USD: 2, LBP: 0 };

const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export { D as Dec };
export type DecimalValue = InstanceType<typeof D>;
type DecimalInput = string | number | DecimalValue | { toString(): string };

export class CurrencyMismatchError extends Error {
  constructor(a: Currency, b: Currency) {
    super(`Cannot combine ${a} with ${b} without an explicit conversion`);
    this.name = "CurrencyMismatchError";
  }
}

export class InvalidAmountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidAmountError";
  }
}

export function toDecimal(value: DecimalInput): DecimalValue {
  if (value instanceof D) return value;
  if (typeof value === "number" && !Number.isFinite(value)) throw new InvalidAmountError("Amount is not finite");
  return new D(typeof value === "number" ? value : value.toString());
}

export class Money {
  readonly amount: DecimalValue;
  readonly currency: Currency;

  private constructor(amount: DecimalValue, currency: Currency) {
    this.amount = amount;
    this.currency = currency;
  }

  static of(amount: DecimalInput, currency: Currency): Money {
    return new Money(toDecimal(amount).toDecimalPlaces(2), currency);
  }

  static zero(currency: Currency): Money {
    return new Money(new D(0), currency);
  }

  /**
   * Parses user input strictly: digits with an optional decimal point, no more
   * decimals than the currency allows, optional thousands separators.
   */
  static parse(input: string, currency: Currency): Money {
    const cleaned = input.trim().replace(/[,\s]/g, "");
    if (!/^\d+(\.\d+)?$/.test(cleaned)) throw new InvalidAmountError("Enter a valid amount");
    const decimals = cleaned.split(".")[1]?.length ?? 0;
    if (decimals > CURRENCY_DP[currency]) {
      throw new InvalidAmountError(
        CURRENCY_DP[currency] === 0 ? `${currency} amounts cannot have decimals` : `At most ${CURRENCY_DP[currency]} decimal places`,
      );
    }
    return Money.of(cleaned, currency);
  }

  private same(other: Money) {
    if (other.currency !== this.currency) throw new CurrencyMismatchError(this.currency, other.currency);
  }

  plus(other: Money): Money {
    this.same(other);
    return new Money(this.amount.plus(other.amount), this.currency);
  }

  minus(other: Money): Money {
    this.same(other);
    return new Money(this.amount.minus(other.amount), this.currency);
  }

  negate(): Money {
    return new Money(this.amount.negated(), this.currency);
  }

  isZero() {
    return this.amount.isZero();
  }
  isNegative() {
    return this.amount.isNegative() && !this.amount.isZero();
  }
  equals(other: Money) {
    return this.currency === other.currency && this.amount.equals(other.amount);
  }

  /** Fixed 2-dp string for storage (NUMERIC(18,2)). */
  toStorage(): string {
    return this.amount.toFixed(2);
  }

  format(locale = "en-US"): string {
    return formatMoney(this.amount, this.currency, locale);
  }

  static sum(items: Money[], currency: Currency): Money {
    return items.reduce((acc, m) => acc.plus(m), Money.zero(currency));
  }
}

export function formatMoney(amount: DecimalInput, currency: Currency, locale = "en-US"): string {
  const dp = CURRENCY_DP[currency];
  const n = toDecimal(amount).toDecimalPlaces(dp);
  const [int, frac] = n.abs().toFixed(dp).split(".");
  const grouped = new Intl.NumberFormat(locale, { useGrouping: true, maximumFractionDigits: 0 }).format(BigInt(int ?? "0"));
  const body = frac ? `${grouped}.${frac}` : grouped;
  const sign = n.isNegative() && !n.isZero() ? "−" : "";
  return currency === "USD" ? `${sign}$${body}` : `${sign}${body} LBP`;
}

/** Sums values grouped by currency — the only safe way to "total" mixed-currency data. */
export function sumByCurrency<T>(rows: T[], pick: (row: T) => { amount: DecimalInput; currency: Currency }) {
  const totals = new Map<Currency, Money>();
  for (const row of rows) {
    const { amount, currency } = pick(row);
    totals.set(currency, (totals.get(currency) ?? Money.zero(currency)).plus(Money.of(amount, currency)));
  }
  return totals;
}
