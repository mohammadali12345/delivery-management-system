import { describe, expect, it } from "vitest";
import { CurrencyMismatchError, formatMoney, InvalidAmountError, Money, sumByCurrency } from "@/domain/money";
import { normalizePhone, tryNormalizePhone } from "@/domain/phone";
import { resolveFee, type FeeRuleLike } from "@/domain/fees";
import { custody, lifecycle, merchantFinance } from "@/domain/state/order-states";
import { InvalidTransitionError } from "@/domain/state/machine";
import { hasPermission, homeFor, ROLE_PERMISSIONS } from "@/domain/permissions";

describe("Money", () => {
  it("adds without floating-point error", () => {
    expect(Money.of("0.1", "USD").plus(Money.of("0.2", "USD")).toStorage()).toBe("0.30");
    const many = Money.sum(Array.from({ length: 1000 }, () => Money.of("0.01", "USD")), "USD");
    expect(many.toStorage()).toBe("10.00");
  });

  it("refuses to combine USD and LBP", () => {
    expect(() => Money.of(1, "USD").plus(Money.of(1, "LBP"))).toThrow(CurrencyMismatchError);
  });

  it("parses input strictly per currency", () => {
    expect(Money.parse("1,250.50", "USD").toStorage()).toBe("1250.50");
    expect(Money.parse("450000", "LBP").toStorage()).toBe("450000.00");
    expect(() => Money.parse("10.505", "USD")).toThrow(InvalidAmountError);
    expect(() => Money.parse("1000.5", "LBP")).toThrow(InvalidAmountError);
    expect(() => Money.parse("-5", "USD")).toThrow(InvalidAmountError);
    expect(() => Money.parse("abc", "USD")).toThrow(InvalidAmountError);
  });

  it("formats both currencies", () => {
    expect(formatMoney("6500", "USD")).toBe("$6,500.00");
    expect(formatMoney("-50", "USD")).toBe("−$50.00");
    expect(formatMoney("4475000", "LBP")).toBe("4,475,000 LBP");
  });

  it("groups totals by currency instead of summing them", () => {
    const totals = sumByCurrency(
      [
        { a: "10", c: "USD" as const },
        { a: "5.5", c: "USD" as const },
        { a: "900000", c: "LBP" as const },
      ],
      (r) => ({ amount: r.a, currency: r.c }),
    );
    expect(totals.get("USD")?.toStorage()).toBe("15.50");
    expect(totals.get("LBP")?.toStorage()).toBe("900000.00");
  });
});

describe("Lebanese phone normalisation", () => {
  it.each([
    ["03 123 456", "+9613123456"],
    ["03123456", "+9613123456"],
    ["70 123 456", "+96170123456"],
    ["+961 71 123 456", "+96171123456"],
    ["00961 76 123456", "+96176123456"],
    ["96181123456", "+96181123456"],
    ["01 234 567", "+9611234567"],
  ])("%s → %s", (input, e164) => {
    expect(normalizePhone(input).e164).toBe(e164);
  });

  it("keeps foreign numbers foreign", () => {
    expect(normalizePhone("+33 6 12 34 56 78").e164).toBe("+33612345678");
    expect(normalizePhone("+971 50 123 4567").country).toBe("AE");
  });

  it("produces wa.me digits and rejects junk", () => {
    expect(normalizePhone("03 123 456").waDigits).toBe("9613123456");
    expect(tryNormalizePhone("12")).toBeNull();
    expect(tryNormalizePhone("hello")).toBeNull();
  });
});

describe("fee resolution", () => {
  const t0 = new Date("2026-01-01");
  const rule = (p: Partial<FeeRuleLike>): FeeRuleLike => ({
    id: Math.random().toString(36),
    scope: "GLOBAL", merchantId: null, zoneId: null, currency: "USD", amount: "5",
    effectiveFrom: t0, effectiveTo: null, ...p,
  });
  const ctx = { merchantId: "m1", zoneId: "z1", currency: "USD" as const, at: new Date("2026-06-01") };

  it("applies priority: override > merchant+zone > merchant > zone > global", () => {
    const rules = [
      rule({ id: "g" }),
      rule({ id: "z", scope: "ZONE", zoneId: "z1", amount: "4" }),
      rule({ id: "m", scope: "MERCHANT", merchantId: "m1", amount: "3" }),
      rule({ id: "mz", scope: "MERCHANT_ZONE", merchantId: "m1", zoneId: "z1", amount: "2" }),
    ];
    expect(resolveFee(rules, { ...ctx, override: "1" })?.source).toBe("OVERRIDE");
    expect(resolveFee(rules, ctx)?.ruleId).toBe("mz");
    expect(resolveFee(rules.slice(0, 3), ctx)?.ruleId).toBe("m");
    expect(resolveFee(rules.slice(0, 2), ctx)?.ruleId).toBe("z");
    expect(resolveFee(rules.slice(0, 1), ctx)?.ruleId).toBe("g");
  });

  it("respects effective dates and currency", () => {
    const old = rule({ id: "old", amount: "5", effectiveTo: new Date("2026-03-01") });
    const current = rule({ id: "new", amount: "6", effectiveFrom: new Date("2026-03-01") });
    expect(resolveFee([old, current], ctx)?.amount).toBe("6");
    expect(resolveFee([old, current], { ...ctx, at: new Date("2026-02-01") })?.amount).toBe("5");
    expect(resolveFee([old, current], { ...ctx, currency: "LBP" })).toBeNull();
  });
});

describe("state machines", () => {
  it("lifecycle follows the documented path", () => {
    expect(lifecycle.can("REGISTERED", "PICKED_UP")).toBe(true);
    expect(lifecycle.can("REGISTERED", "OUT_FOR_DELIVERY")).toBe(false);
    expect(lifecycle.can("DELIVERED", "CANCELLED")).toBe(false);
    expect(() => lifecycle.assert("IN_WAREHOUSE", "DELIVERED")).toThrow(InvalidTransitionError);
    expect(lifecycle.terminal).toEqual(expect.arrayContaining(["VOIDED", "REJECTED", "LOST"]));
    // Delivered / cancelled only leave through audited supervisor corrections.
    expect(lifecycle.can("DELIVERED", "OUT_FOR_DELIVERY")).toBe(true);
    expect(lifecycle.can("DELIVERED", "IN_WAREHOUSE")).toBe(false);
    expect(lifecycle.can("CANCELLED", "IN_WAREHOUSE")).toBe(false);
  });

  it("custody cannot skip the warehouse", () => {
    expect(custody.can("WITH_PICKUP_AGENT", "WITH_DRIVER")).toBe(false);
    expect(custody.can("AT_MERCHANT", "AT_WAREHOUSE")).toBe(false);
    expect(custody.can("WITH_DRIVER", "RETURNED_TO_MERCHANT")).toBe(false);
  });

  it("an advance cannot be marked paid before it is approved", () => {
    expect(merchantFinance.can("ELIGIBLE", "ADVANCE_PAID")).toBe(false);
    expect(merchantFinance.can("IN_ADVANCE_DRAFT", "ADVANCE_PAID")).toBe(false);
    expect(merchantFinance.can("NOT_ELIGIBLE", "IN_ADVANCE_DRAFT")).toBe(false);
  });
});

describe("permission matrix", () => {
  it("drivers and merchants cannot touch money or settings", () => {
    for (const role of ["DRIVER", "MERCHANT", "PICKUP", "DATA_ENTRY"] as const) {
      expect(hasPermission(role, "ledger.post")).toBe(false);
      expect(hasPermission(role, "orders.edit_financial")).toBe(false);
      expect(hasPermission(role, "settings.manage")).toBe(false);
    }
  });

  it("only super admin and accountant can post to the ledger", () => {
    const posters = Object.entries(ROLE_PERMISSIONS).filter(([, p]) => p.includes("ledger.post")).map(([r]) => r);
    expect(posters.sort()).toEqual(["ACCOUNTANT", "SUPER_ADMIN"]);
  });

  it("routes each role to its home", () => {
    expect(homeFor("DRIVER")).toBe("/driver");
    expect(homeFor("MERCHANT")).toBe("/portal");
    expect(homeFor("ACCOUNTANT")).toBe("/dashboard");
  });
});
