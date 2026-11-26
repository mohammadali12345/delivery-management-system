import { FileSpreadsheet, HandCoins } from "lucide-react";
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from "@/domain/finance-policy";
import { requirePermission } from "@/server/auth/guard";
import { portalAdjustments, portalAdvances, portalCurrencies } from "@/server/modules/portal/queries";
import { ADJUSTMENT_TYPE_LABEL, humanize } from "@/lib/labels";
import { formatDate, formatDateTime } from "@/lib/utils";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { EmptyState, PageHeader } from "@/components/app/page";
import { CurrencyDisplay } from "@/components/app/currency";
import { MerchantStatement } from "@/components/app/merchant-statement";

export const metadata = { title: "Statements" };

export default async function PortalStatements() {
  const actor = await requirePermission("portal.access");
  const [advances, adjustments, currencies] = await Promise.all([portalAdvances(actor), portalAdjustments(actor), portalCurrencies(actor)]);
  return (
    <>
      <PageHeader title="Statements" description="Advances, payments, adjustments and your balance — from our accounting ledger. USD and LBP are kept separate." />
      <div className="space-y-4">
        {currencies.length ? currencies.map((c) => <MerchantStatement key={c} actor={actor} merchantId={actor.merchantId!} currency={c} />) : <Card><EmptyState icon={FileSpreadsheet} title="No statements yet" /></Card>}

        <Card className="overflow-hidden">
          <CardHeader title="Advances" description="Approved advances on your verified orders, and what has been paid" />
          {advances.length ? (
            <ul className="divide-y divide-border">
              {advances.map((a) => (
                <li key={a.id} className="px-4 py-3 text-[13px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[12.5px] font-medium">{a.code}</span>
                    <Badge tone={a.status === "PAID" ? "success" : "warning"}>{humanize(a.status)}</Badge>
                    <span className="text-muted">{a._count.items} orders · approved {a.approvedAt ? formatDate(a.approvedAt) : ""}</span>
                    <span className="ms-auto text-end">
                      <CurrencyDisplay amount={a.netPayable} currency={a.currency} className="font-semibold" />
                      <span className="block text-[12px] text-muted">paid <CurrencyDisplay amount={a.paidAmount} currency={a.currency} /></span>
                    </span>
                  </div>
                  <div className="mt-1 text-[12px] text-muted">
                    COD <CurrencyDisplay amount={a.grossCod} currency={a.currency} /> − fees <CurrencyDisplay amount={a.fees} currency={a.currency} />
                    {!a.offsets.isZero() && <> − offsets <CurrencyDisplay amount={a.offsets} currency={a.currency} /></>}
                  </div>
                  {a.payments.map((p) => (
                    <div key={p.id} className="mt-0.5 text-[12px] text-muted">
                      Paid {formatDateTime(p.paidAt)} · {PAYMENT_METHOD_LABEL[p.method as PaymentMethod] ?? p.method}{p.reference ? ` · ${p.reference}` : ""} · <CurrencyDisplay amount={p.amount} currency={a.currency} />
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={HandCoins} title="No advances yet" description="Advances appear here once they are approved by our accounting team." />
          )}
        </Card>

        {adjustments.length > 0 && (
          <Card className="overflow-hidden">
            <CardHeader title="Adjustments" description="Positive = charged to you, negative = credited to you" />
            <ul className="divide-y divide-border">
              {adjustments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
                  <span className="font-mono text-[12.5px]">{a.code}</span>
                  <span>{ADJUSTMENT_TYPE_LABEL[a.type]}{a.order ? ` · ${a.order.trackingCode}` : ""}</span>
                  <span className="text-muted">{a.reason}</span>
                  <CurrencyDisplay amount={a.amount} currency={a.currency} className="ms-auto font-medium" />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
