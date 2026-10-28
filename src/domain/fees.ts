// Delivery-fee resolution. Priority: order override > merchant+zone > merchant > zone > global.
// The resolved fee is snapshotted onto the order; changing a rule never rewrites history.
import type { Currency } from "./money";

export type FeeRuleLike = {
  id: string;
  scope: "GLOBAL" | "ZONE" | "MERCHANT" | "MERCHANT_ZONE";
  merchantId: string | null;
  zoneId: string | null;
  currency: Currency;
  amount: { toString(): string };
  effectiveFrom: Date;
  effectiveTo: Date | null;
};

export type ResolvedFee = { amount: string; ruleId: string | null; source: string };

const PRIORITY: FeeRuleLike["scope"][] = ["MERCHANT_ZONE", "MERCHANT", "ZONE", "GLOBAL"];

export function isRuleActive(rule: Pick<FeeRuleLike, "effectiveFrom" | "effectiveTo">, at: Date): boolean {
  return rule.effectiveFrom <= at && (rule.effectiveTo === null || rule.effectiveTo > at);
}

export function resolveFee(
  rules: FeeRuleLike[],
  ctx: { merchantId: string; zoneId: string; currency: Currency; at?: Date; override?: string | null },
): ResolvedFee | null {
  if (ctx.override != null && ctx.override !== "") {
    return { amount: ctx.override, ruleId: null, source: "OVERRIDE" };
  }
  const at = ctx.at ?? new Date();
  const matches = (r: FeeRuleLike) => {
    if (r.currency !== ctx.currency || !isRuleActive(r, at)) return false;
    switch (r.scope) {
      case "MERCHANT_ZONE":
        return r.merchantId === ctx.merchantId && r.zoneId === ctx.zoneId;
      case "MERCHANT":
        return r.merchantId === ctx.merchantId;
      case "ZONE":
        return r.zoneId === ctx.zoneId;
      case "GLOBAL":
        return true;
    }
  };
  for (const scope of PRIORITY) {
    // Latest effective rule within the scope wins.
    const hit = rules
      .filter((r) => r.scope === scope && matches(r))
      .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0];
    if (hit) return { amount: hit.amount.toString(), ruleId: hit.id, source: scope };
  }
  return null;
}
