import Link from "next/link";
import { FileClock } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { postingEnabled } from "@/server/modules/finance/common";
import { adjustmentCandidates, listAdjustments, type AdjustmentRow } from "@/server/modules/finance/queries";
import { ADJUSTMENT_TONE, ADJUSTMENT_TYPE_LABEL, humanize, ORDER_STATUS_LABEL } from "@/lib/labels";
import { formatDateTime, sp, type SearchParams } from "@/lib/utils";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { CurrencyDisplay } from "@/components/app/currency";
import { PostingBanner } from "@/components/app/posting-banner";
import { DecideAdjustment, RequestAdjustment } from "./adjustment-controls";

export const metadata = { title: "Adjustments" };

export default async function AdjustmentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("accounting.view");
  const canRequest = hasPermission(actor.role, "accounting.advances");
  const canDecide = hasPermission(actor.role, "accounting.adjustments.approve");
  const enabled = postingEnabled();
  const params = await searchParams;
  const view = sp(params, "view") === "all" ? "all" : "pending";
  const [rows, candidates, merchants] = await Promise.all([
    listAdjustments({ status: view === "pending" ? ["PENDING_APPROVAL"] : undefined }),
    adjustmentCandidates(),
    canRequest ? db.merchant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);

  const columns: Column<AdjustmentRow>[] = [
    { key: "code", header: "Adjustment", mobile: "title", cell: (a) => <span className="font-mono text-[12.5px] font-medium">{a.code}</span> },
    { key: "merchant", header: "Merchant", mobile: "subtitle", cell: (a) => <Link href={`/merchants/${a.merchant.id}?tab=finance`} className="hover:text-primary">{a.merchant.name}</Link> },
    { key: "type", header: "Type", cell: (a) => ADJUSTMENT_TYPE_LABEL[a.type] },
    { key: "order", header: "Order", cell: (a) => (a.order ? <Link href={`/orders/${a.order.id}`} className="font-mono text-[12px] hover:text-primary">{a.order.trackingCode}</Link> : <span className="text-subtle">—</span>) },
    { key: "amount", header: "Amount", align: "end", mobile: "meta", cell: (a) => <CurrencyDisplay amount={a.amount} currency={a.currency} className="font-medium" /> },
    { key: "reason", header: "Reason", cell: (a) => <span className="line-clamp-2 max-w-[22rem] whitespace-normal text-muted">{a.reason}</span> },
    { key: "by", header: "Requested", cell: (a) => <span className="text-muted">{a.requestedBy.name} · {formatDateTime(a.createdAt)}</span> },
    { key: "status", header: "Status", mobile: "badge", cell: (a) => <Badge tone={ADJUSTMENT_TONE[a.status]}>{humanize(a.status)}</Badge> },
    ...(canDecide
      ? [{ key: "decide", header: "", align: "end" as const, mobile: "meta" as const, cell: (a: AdjustmentRow) => (a.status === "PENDING_APPROVAL" ? <DecideAdjustment id={a.id} code={a.code} canApprove={enabled} ownRequest={a.requestedBy.id === actor.id} /> : null) }]
      : []),
  ];

  return (
    <PageBody>
      <PageHeader
        title="Adjustments"
        description="Charges to and credits for merchants, outside advances: cancellations after an advance, return fees, COD differences, manual corrections. Positive amounts are owed by the merchant."
        actions={canRequest && <RequestAdjustment merchants={merchants} />}
      />
      <PostingBanner enabled={enabled} compact />

      {candidates.length > 0 && (
        <Card className="mb-4 overflow-hidden">
          <CardHeader title="Orders that may need an adjustment" description="Cancelled after the merchant was advanced, or delivered with a different COD. Nothing is calculated automatically — the amount depends on open questions #1 and #9." />
          <ul className="divide-y divide-border">
            {candidates.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
                <Link href={`/orders/${o.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{o.trackingCode}</Link>
                <span className="text-muted">{o.merchant.name} · {o.customerName} · {ORDER_STATUS_LABEL[o.status]}</span>
                <span className="text-[12.5px]">
                  {o.codDiscrepancy ? <>COD <CurrencyDisplay amount={o.codAmount} currency={o.currency} /> → collected <CurrencyDisplay amount={o.codCollected ?? "0"} currency={o.currency} /></> : <>advanced, then cancelled</>}
                </span>
                <span className="ms-auto flex items-center gap-2">
                  {o.adjustments.map((a) => <Badge key={a.code} tone={ADJUSTMENT_TONE[a.status]}>{a.code}</Badge>)}
                  {canRequest && o.adjustments.length === 0 && (
                    <RequestAdjustment merchants={[]} preset={{ merchantId: o.merchant.id, currency: o.currency, orderId: o.id, tracking: o.trackingCode, type: o.codDiscrepancy ? "COD_DISCREPANCY" : "CANCELLATION_REVERSAL" }} />
                  )}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <LinkTabs id="adj-tabs" items={[{ href: "/accounting/adjustments", label: "Waiting for approval", active: view === "pending" }, { href: "/accounting/adjustments?view=all", label: "All", active: view === "all" }]} />
      <div className="mt-4">
        <DataTable rows={rows} columns={columns} rowKey={(a) => a.id} basePath="/accounting/adjustments" searchParams={params} empty={<EmptyState icon={FileClock} title={view === "pending" ? "Nothing waiting for approval" : "No adjustments yet"} />} />
      </div>
    </PageBody>
  );
}
