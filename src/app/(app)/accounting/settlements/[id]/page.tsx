import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { postingEnabled } from "@/server/modules/finance/common";
import { getSettlement } from "@/server/modules/finance/queries";
import { humanize, SETTLEMENT_TONE } from "@/lib/labels";
import { formatDateTime, type SearchParams } from "@/lib/utils";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { DefinitionList, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { CurrencyDisplay } from "@/components/app/currency";
import { CashCount, VoidSettlement } from "./settlement-controls";

export const metadata = { title: "Settlement" };

export default async function SettlementPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("accounting.view");
  const canManage = hasPermission(actor.role, "accounting.settlements");
  const { id } = await params;
  const sp = await searchParams;
  const s = await getSettlement(id);
  if (!s) notFound();
  const cur = s.currency;
  type Item = (typeof s.items)[number];
  const columns: Column<Item>[] = [
    { key: "tracking", header: "Order", mobile: "title", cell: (i) => <Link href={`/orders/${i.order.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{i.order.trackingCode}</Link> },
    { key: "customer", header: "Recipient", mobile: "subtitle", cell: (i) => i.order.customerName },
    { key: "merchant", header: "Merchant", cell: (i) => i.order.merchant.name },
    { key: "delivered", header: "Delivered", cell: (i) => <span className="text-muted">{i.order.deliveredAt ? formatDateTime(i.order.deliveredAt) : "—"}</span> },
    { key: "cod", header: "COD", align: "end", cell: (i) => <CurrencyDisplay amount={i.order.codAmount} currency={cur} muted /> },
    {
      key: "collected", header: "Collected", align: "end", mobile: "meta",
      cell: (i) => (
        <span className="inline-flex items-center gap-1">
          {i.order.codDiscrepancy && <CircleAlert className="size-3.5 text-warning" aria-label="Differs from COD" />}
          <CurrencyDisplay amount={i.amount} currency={cur} className="font-medium" />
        </span>
      ),
    },
  ];
  return (
    <PageBody>
      <PageHeader
        title={<span className="font-mono">{s.code}</span>}
        meta={<Badge tone={SETTLEMENT_TONE[s.status]}>{humanize(s.status)}</Badge>}
        description={<>Cash settlement for <Link href={`/drivers/${s.driver.id}`} className="font-medium text-fg hover:text-primary">{s.driver.name}</Link> in {cur} · prepared {formatDateTime(s.createdAt)} by {s.preparedBy.name}</>}
        actions={s.status === "OPEN" && canManage ? <VoidSettlement id={s.id} /> : null}
      />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <div className="xl:col-span-2">
          <DataTable rows={s.items} columns={columns} rowKey={(i) => i.id} basePath={`/accounting/settlements/${s.id}`} searchParams={sp} />
        </div>
        <div className="space-y-4">
          {s.status === "OPEN" ? (
            <CashCount id={s.id} currency={cur} expected={s.expectedAmount.toFixed(2)} enabled={postingEnabled()} canConfirm={canManage} />
          ) : (
            <Card>
              <CardHeader title="Result" />
              <div className="p-4">
                <DefinitionList
                  className="sm:grid-cols-1"
                  items={[
                    { label: "Expected", value: <CurrencyDisplay amount={s.expectedAmount} currency={cur} /> },
                    { label: "Received", value: s.receivedAmount ? <CurrencyDisplay amount={s.receivedAmount} currency={cur} /> : null },
                    { label: "Difference", value: s.difference ? <CurrencyDisplay amount={s.difference} currency={cur} className={s.difference.isZero() ? "" : "font-semibold text-danger-fg"} /> : null },
                    { label: "Note", value: s.note },
                    { label: "Confirmed", value: s.confirmedAt ? `${formatDateTime(s.confirmedAt)} · ${s.confirmedBy?.name}` : null },
                    { label: "Voided", value: s.voidedAt ? `${formatDateTime(s.voidedAt)} — ${s.voidReason}` : null },
                  ]}
                />
              </div>
            </Card>
          )}
        </div>
      </div>
    </PageBody>
  );
}
