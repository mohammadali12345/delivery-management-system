import Link from "next/link";
import { notFound } from "next/navigation";
import { Money } from "@/domain/money";
import { hasPermission } from "@/domain/permissions";
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from "@/domain/finance-policy";
import { requirePermission } from "@/server/auth/guard";
import { financePolicy, postingEnabled } from "@/server/modules/finance/common";
import { getAdvance, offsettableAdjustments } from "@/server/modules/finance/queries";
import { ADVANCE_TONE, humanize, ORDER_STATUS_LABEL } from "@/lib/labels";
import { formatDate, formatDateTime, type SearchParams } from "@/lib/utils";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { DefinitionList, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { SelectionProvider } from "@/components/app/table-client";
import { CurrencyDisplay } from "@/components/app/currency";
import { PostingBanner } from "@/components/app/posting-banner";
import { LockedButton } from "../../finance-buttons";
import { ApproveAdvance, DiscardDraft, RecordPayment, RemoveFromDraftBar } from "./advance-controls";

export const metadata = { title: "Advance" };

export default async function AdvancePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("accounting.view");
  const canManage = hasPermission(actor.role, "accounting.advances");
  const { id } = await params;
  const sp = await searchParams;
  const a = await getAdvance(id);
  if (!a) notFound();
  const enabled = postingEnabled();
  const cur = a.currency;
  const isDraft = a.status === "DRAFT";
  const payable = a.status === "APPROVED" || a.status === "PARTIALLY_PAID";
  const remaining = Money.of(a.netPayable.toString(), cur).minus(Money.of(a.paidAmount.toString(), cur));
  const offsets = isDraft && canManage ? await offsettableAdjustments(a.merchantId, cur) : [];
  const due = Money.of(a.grossCod.toString(), cur).minus(Money.of(a.fees.toString(), cur));

  type Item = (typeof a.items)[number];
  const columns: Column<Item>[] = [
    { key: "tracking", header: "Order", mobile: "title", cell: (i) => <Link href={`/orders/${i.order.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{i.order.trackingCode}</Link> },
    { key: "customer", header: "Recipient", mobile: "subtitle", cell: (i) => i.order.customerName },
    { key: "status", header: "Status", mobile: "meta", cell: (i) => <span className="text-muted">{ORDER_STATUS_LABEL[i.order.status]}</span> },
    { key: "received", header: "Verified", cell: (i) => <span className="text-muted">{i.order.receivedAt ? formatDate(i.order.receivedAt) : "—"}</span> },
    { key: "cod", header: "COD", align: "end", mobile: "meta", cell: (i) => <CurrencyDisplay amount={i.codAmount} currency={cur} /> },
    { key: "fee", header: "Fee", align: "end", cell: (i) => <CurrencyDisplay amount={`-${i.deliveryFee.toString()}`} currency={cur} muted /> },
  ];

  return (
    <PageBody>
      <PageHeader
        title={<span className="font-mono">{a.code}</span>}
        meta={<Badge tone={ADVANCE_TONE[a.status]}>{humanize(a.status)}</Badge>}
        description={<>Advance to <Link href={`/merchants/${a.merchant.id}?tab=finance`} className="font-medium text-fg hover:text-primary">{a.merchant.name}</Link> in {cur} · prepared {formatDateTime(a.createdAt)} by {a.createdBy.name}</>}
        actions={
          canManage && (
            <>
              {isDraft && <DiscardDraft id={a.id} />}
              {isDraft && (enabled ? <ApproveAdvance id={a.id} currency={cur} dueBeforeOffsets={due.toStorage()} offsets={offsets.map((o) => ({ id: o.id, code: o.code, reason: o.reason, remaining: o.remaining.toStorage() }))} /> : <LockedButton label="Approve" />)}
              {payable && (enabled ? <RecordPayment id={a.id} currency={cur} remaining={remaining.toStorage()} methods={financePolicy().paymentMethods} /> : <LockedButton label="Record payment" />)}
            </>
          )
        }
      />
      {(isDraft || payable) && <PostingBanner enabled={enabled} compact />}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { l: "COD total", v: a.grossCod.toString() },
          { l: "Delivery fees", v: `-${a.fees.toString()}` },
          { l: "Offsets", v: `-${a.offsets.toString()}` },
          { l: isDraft ? "Net (indicative)" : "Net payable", v: a.netPayable.toString(), strong: true },
          { l: "Paid", v: a.paidAmount.toString() },
        ].map((s) => (
          <Card key={s.l} className="px-4 py-3">
            <div className="text-[12px] text-muted">{s.l}</div>
            <CurrencyDisplay amount={s.v} currency={cur} className={`mt-1 block text-[19px] tracking-[-0.02em] ${s.strong ? "font-semibold" : "font-medium"}`} />
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <div className="xl:col-span-2">
          <SelectionProvider>
            <DataTable rows={a.items} columns={columns} rowKey={(i) => i.order.id} basePath={`/accounting/advances/${a.id}`} searchParams={sp} selectable={isDraft && canManage} />
            {isDraft && canManage && <RemoveFromDraftBar id={a.id} />}
          </SelectionProvider>
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Details" />
            <div className="p-4">
              <DefinitionList
                className="sm:grid-cols-1"
                items={[
                  { label: "Orders", value: String(a.items.length) },
                  { label: "Approved", value: a.approvedAt ? `${formatDateTime(a.approvedAt)} · ${a.approvedBy?.name}` : null },
                  { label: "Journal", value: a.journalId ? <Link className="font-mono text-[12px] hover:text-primary" href={`/accounting/transactions?q=${a.journalId}`}>{a.journalId.slice(-10)}</Link> : null },
                  { label: "Voided", value: a.voidedAt ? `${formatDateTime(a.voidedAt)} — ${a.voidReason}` : null },
                ]}
              />
            </div>
          </Card>
          {a.allocations.length > 0 && (
            <Card>
              <CardHeader title="Offsets" description="Approved charges deducted from this advance" />
              <ul className="divide-y divide-border">
                {a.allocations.map((x) => (
                  <li key={x.id} className="flex justify-between px-4 py-2.5 text-[13px]"><span className="font-mono">{x.adjustment.code}</span><CurrencyDisplay amount={x.amount} currency={cur} /></li>
                ))}
              </ul>
            </Card>
          )}
          <Card>
            <CardHeader title="Payments" description="Money actually paid to the merchant" />
            {a.payments.length ? (
              <ul className="divide-y divide-border">
                {a.payments.map((p) => (
                  <li key={p.id} className="px-4 py-2.5 text-[13px]">
                    <div className="flex justify-between"><span>{PAYMENT_METHOD_LABEL[p.method as PaymentMethod] ?? p.method}{p.reference ? ` · ${p.reference}` : ""}</span><CurrencyDisplay amount={p.amount} currency={cur} className="font-medium" /></div>
                    <div className="text-[12px] text-muted">{formatDateTime(p.paidAt)} · {p.paidBy.name}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-5 text-center text-[12.5px] text-subtle">{isDraft ? "A draft is not owed yet — approve it first." : "No payments recorded."}</p>
            )}
          </Card>
        </div>
      </div>
    </PageBody>
  );
}
