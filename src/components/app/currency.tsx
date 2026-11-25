import { formatMoney, type Currency } from "@/domain/money";
import { cn } from "@/lib/utils";
import { moneyParts } from "@/components/v2/format";
import { Card } from "@/components/ui/primitives";

export function CurrencyDisplay({
  amount,
  currency,
  className,
  muted,
}: {
  amount: string | number | { toString(): string };
  currency: Currency;
  className?: string;
  muted?: boolean;
}) {
  const text = formatMoney(amount.toString(), currency);
  const negative = text.startsWith("−");
  const { figure } = moneyParts(amount, currency);
  // Two spellings of the same amount: the current design shows "$1,234.50", the Midnight
  // preview shows the currency code first ("USD 1,234.50"). CSS shows exactly one.
  return (
    <span data-currency={currency} className={cn("tabular whitespace-nowrap", negative && "text-danger-fg", muted && "text-muted", className)}>
      <span className="mn-money-v1">{text}</span>
      <span className="mn-money-v2"><span className="mn-cur">{currency}</span> {negative && "−"}{figure}</span>
    </span>
  );
}

/** Shows one line per currency — USD and LBP are never summed. */
export function MoneyStack({ totals, className }: { totals: { currency: Currency; amount: string }[]; className?: string }) {
  if (totals.length === 0) return <CurrencyDisplay amount="0" currency="USD" className={className} />;
  return (
    <span className={cn("flex flex-col gap-0.5", className)}>
      {totals.map((t) => (
        <CurrencyDisplay key={t.currency} amount={t.amount} currency={t.currency} />
      ))}
    </span>
  );
}

export function FinancialSummaryCard({
  title,
  description,
  rows,
  footer,
}: {
  title: string;
  description?: string;
  rows: { label: string; totals: { currency: Currency; amount: string }[]; hint?: string }[];
  footer?: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-border px-4 py-3">
        <h3 className="text-[13.5px] font-semibold">{title}</h3>
        {description && <p className="mt-0.5 text-[12.5px] text-muted">{description}</p>}
      </div>
      <dl className="divide-y divide-border">
        {rows.map((r) => (
          <div key={r.label} className="flex items-start justify-between gap-4 px-4 py-3">
            <dt className="text-[13px] text-muted">
              {r.label}
              {r.hint && <div className="mt-0.5 text-[11.5px] text-subtle">{r.hint}</div>}
            </dt>
            <dd className="text-end text-[13.5px] font-medium">
              <MoneyStack totals={r.totals} />
            </dd>
          </div>
        ))}
      </dl>
      {footer && <div className="border-t border-border bg-surface-2 px-4 py-2.5 text-[12px] text-muted">{footer}</div>}
    </Card>
  );
}
