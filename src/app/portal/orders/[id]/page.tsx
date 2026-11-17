import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleAlert } from "lucide-react";
import { merchantTracking } from "@/domain/merchant-tracking";
import { requirePermission } from "@/server/auth/guard";
import { portalOrder } from "@/server/modules/portal/queries";
import { formatDate, formatDateTime } from "@/lib/utils";
import { Card, CardHeader } from "@/components/ui/primitives";
import { DefinitionList, PageHeader } from "@/components/app/page";
import { CurrencyDisplay } from "@/components/app/currency";
import { OrderStatusBadge, ReturnStageBadge } from "@/components/app/status";
import { ActivityTimeline } from "@/components/app/timeline";

export const metadata = { title: "Order" };

/** Merchant wording for the financial side of one order. */
const MONEY: Record<string, string> = {
  NOT_ELIGIBLE: "Not yet eligible (waiting for warehouse check)",
  ELIGIBLE: "Checked at the warehouse — eligible for your next advance",
  IN_ADVANCE_DRAFT: "Being prepared for your next advance",
  ADVANCE_APPROVED: "Included in an approved advance",
  ADVANCE_PAID: "Paid to you in an advance",
  ADJUSTMENT_PENDING: "Cancelled after being advanced — adjustment under review",
  ADJUSTED: "Adjusted (see your statement)",
};

export default async function PortalOrder({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("portal.access");
  const { id } = await params;
  const o = await portalOrder(actor, id); // scoped: another merchant's order → 404
  if (!o) notFound();
  const steps = merchantTracking(o.events).reverse();
  return (
    <>
      <Link href="/portal/orders" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg"><ArrowLeft className="size-4 rtl-flip" /> My orders</Link>
      <PageHeader
        title={<span className="font-mono">{o.trackingCode}</span>}
        meta={<><OrderStatusBadge status={o.status} />{o.status === "CANCELLED" && <ReturnStageBadge stage={o.returnStage} />}</>}
        description={`Barcode ${o.barcode} · registered ${formatDateTime(o.createdAt)}`}
      />
      {o.codDiscrepancy && o.codCollected && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-4 py-2.5 text-[13px] text-warning-fg">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <span>The customer paid <CurrencyDisplay amount={o.codCollected} currency={o.currency} /> instead of <CurrencyDisplay amount={o.codAmount} currency={o.currency} />. Our team will contact you about the difference.</span>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader title="Delivery" />
            <div className="p-4">
              <DefinitionList
                items={[
                  { label: "Recipient", value: o.customerName },
                  { label: "Area", value: `${o.zone.name}${o.city ? ` · ${o.city}` : ""}` },
                  { label: "Address", value: o.address },
                  { label: "Your reference", value: o.externalRef },
                  { label: "Postponed to", value: o.status === "POSTPONED" && o.postponedUntil ? formatDate(o.postponedUntil) : null },
                  { label: "Delivery attempts", value: o.attemptCount ? String(o.attemptCount) : null },
                  { label: "Delivered", value: o.deliveredAt ? formatDateTime(o.deliveredAt) : null },
                  { label: "Returned to you", value: o.returnedAt ? formatDateTime(o.returnedAt) : null },
                ]}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Money" />
            <div className="p-4">
              <DefinitionList
                items={[
                  { label: "COD to collect", value: <CurrencyDisplay amount={o.codAmount} currency={o.currency} /> },
                  { label: "Collected", value: o.codCollected ? <CurrencyDisplay amount={o.codCollected} currency={o.currency} /> : null },
                  { label: "Delivery fee", value: <CurrencyDisplay amount={o.deliveryFee} currency={o.currency} /> },
                  { label: "Advance", value: MONEY[o.merchantFinStatus] },
                ]}
              />
            </div>
          </Card>
        </div>
        <Card>
          <CardHeader title="Tracking" />
          <div className="p-4">
            <ActivityTimeline items={steps.map((s, i) => ({ id: String(i), at: s.at, kind: s.kind, title: s.title }))} />
          </div>
        </Card>
      </div>
    </>
  );
}
