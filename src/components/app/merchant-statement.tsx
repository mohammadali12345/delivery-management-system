// Merchant statement from the ledger (one currency): opening balance, every line,
// running balance, closing balance. Shared by the staff merchant page and the
// merchant portal. Positive balance = the company owes the merchant.
import { BookOpenCheck } from "lucide-react";
import type { Currency } from "@/generated/prisma/enums";
import { merchantStatement } from "@/server/modules/finance/statements";
import { authorizeMerchantFinance } from "@/server/modules/finance/access";
import type { Actor } from "@/server/auth/guard";
import { formatDateTime } from "@/lib/utils";
import { Card, CardHeader } from "@/components/ui/primitives";
import { CurrencyDisplay } from "./currency";
import { EmptyState } from "./page";

const TYPE_LABEL: Record<string, string> = {
  ADVANCE_APPROVED: "Advance approved",
  ADVANCE_PAYMENT: "Payment to you",
  ADJUSTMENT: "Adjustment",
  MERCHANT_REPAYMENT: "Payment received from you",
  MERCHANT_PAYOUT: "Payment to you",
  REVERSAL: "Correction (reversal)",
};

export async function MerchantStatement({ actor, merchantId, currency, from, to }: { actor: Actor; merchantId: string; currency: Currency; from?: Date; to?: Date }) {
  // Finance roles, or the merchant itself (portal). Checked before the ledger is read.
  authorizeMerchantFinance(actor, merchantId);
  const st = await merchantStatement(merchantId, currency, from, to);
  return (
    <Card className="overflow-hidden">
      <CardHeader title={`Statement · ${currency}`} description="From the ledger. Positive balance = owed to the merchant." />
      {st.lines.length === 0 ? (
        <EmptyState compact icon={BookOpenCheck} title="No entries yet" description={st.hasAccount ? "No entries in this period." : "Nothing has been posted for this merchant in this currency."} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="border-b border-border text-start text-[12px] text-muted">
                <th className="px-4 py-2 text-start font-medium">Date</th>
                <th className="px-4 py-2 text-start font-medium">Description</th>
                <th className="px-4 py-2 text-end font-medium">Charged / paid</th>
                <th className="px-4 py-2 text-end font-medium">Credited</th>
                <th className="px-4 py-2 text-end font-medium">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr className="bg-surface-2">
                <td className="px-4 py-2 text-muted" colSpan={4}>Opening balance</td>
                <td className="px-4 py-2 text-end"><CurrencyDisplay amount={st.opening.amount} currency={currency} className="font-medium" /></td>
              </tr>
              {st.lines.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap px-4 py-2 text-muted">{formatDateTime(l.at)}</td>
                  <td className="px-4 py-2">
                    <div>{TYPE_LABEL[l.type] ?? l.type}</div>
                    <div className="text-[12px] text-muted">{l.memo}{l.orderTracking ? ` · ${l.orderTracking}` : ""}</div>
                  </td>
                  <td className="px-4 py-2 text-end">{l.debit.isZero() ? "" : <CurrencyDisplay amount={l.debit.amount} currency={currency} />}</td>
                  <td className="px-4 py-2 text-end">{l.credit.isZero() ? "" : <CurrencyDisplay amount={l.credit.amount} currency={currency} />}</td>
                  <td className="px-4 py-2 text-end"><CurrencyDisplay amount={l.balance.amount} currency={currency} /></td>
                </tr>
              ))}
              <tr className="bg-surface-2 font-medium">
                <td className="px-4 py-2" colSpan={4}>Closing balance {st.closing.isNegative() ? "(owed by the merchant)" : "(owed to the merchant)"}</td>
                <td className="px-4 py-2 text-end"><CurrencyDisplay amount={st.closing.amount} currency={currency} className="font-semibold" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
