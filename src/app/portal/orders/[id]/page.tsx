import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { getOrder } from "@/server/modules/orders/queries";
import { formatDateTime } from "@/lib/utils";
import { Card, CardHeader } from "@/components/ui/primitives";
import { DefinitionList, PageHeader } from "@/components/app/page";
import { CurrencyDisplay } from "@/components/app/currency";
import { OrderStatusBadge } from "@/components/app/status";
import { ActivityTimeline } from "@/components/app/timeline";

export const metadata = { title: "Order" };

export default async function PortalOrder({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("portal.access");
  const { id } = await params;
  const o = await getOrder(actor, id); // scoped: another merchant's order → 404
  if (!o) notFound();
  return (
    <>
      <Link href="/portal/orders" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg"><ArrowLeft className="size-4 rtl-flip" /> My orders</Link>
      <PageHeader title={<span className="font-mono">{o.trackingCode}</span>} meta={<OrderStatusBadge status={o.status} />} description={`Barcode ${o.barcode} · registered ${formatDateTime(o.createdAt)}`} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Delivery" />
          <div className="p-4">
            <DefinitionList
              items={[
                { label: "Recipient", value: o.customerName },
                { label: "Area", value: o.zone.name },
                { label: "Address", value: o.address },
                { label: "COD", value: <CurrencyDisplay amount={o.codAmount} currency={o.currency} /> },
                { label: "Delivery fee", value: <CurrencyDisplay amount={o.deliveryFee} currency={o.currency} /> },
                { label: "Your reference", value: o.externalRef },
              ]}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="Tracking" />
          <div className="p-4">
            <ActivityTimeline
              items={o.events.map((e) => ({
                id: e.id,
                at: e.createdAt,
                kind: e.type === "CREATED" ? "create" : e.dimension === "custody" ? "custody" : "status",
                title: e.note ?? e.type.replaceAll("_", " ").toLowerCase(),
              }))}
            />
          </div>
        </Card>
      </div>
    </>
  );
}
