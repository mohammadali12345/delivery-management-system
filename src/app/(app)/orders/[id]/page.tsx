import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, MessageCircle, Phone, Printer, Store } from "lucide-react";
import { formatMoney, toDecimal } from "@/domain/money";
import { tryNormalizePhone } from "@/domain/phone";
import { requirePermission } from "@/server/auth/guard";
import { getOrder } from "@/server/modules/orders/queries";
import { formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/primitives";
import { Tip } from "@/components/ui/overlays";
import { DefinitionList, DemoDataBadge, PageBody, PageHeader } from "@/components/app/page";
import { CodStatusBadge, CustodyBadge, MerchantFinBadge, OrderStatusBadge, ReturnStageBadge } from "@/components/app/status";
import { ActivityTimeline } from "@/components/app/timeline";
import { CurrencyDisplay } from "@/components/app/currency";

export const metadata = { title: "Order details" };

const BATCH_LABEL = { PICKUP: "Pickup", WAREHOUSE_RECEIPT: "Warehouse receipt", DISPATCH: "Dispatch", RETURN_RECEIPT: "Return receipt", MERCHANT_RETURN: "Merchant return" };
const FEE_SOURCE: Record<string, string> = { OVERRIDE: "Manual override", MERCHANT_ZONE: "Merchant + area rule", MERCHANT: "Merchant rule", ZONE: "Area rule", GLOBAL: "Default rule", SEED: "Development seed" };

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("orders.view.all");
  const { id } = await params;
  const order = await getOrder(actor, id);
  if (!order) notFound();

  const phone = tryNormalizePhone(order.phone);
  const net = toDecimal(order.codAmount.toString()).minus(toDecimal(order.deliveryFee.toString()));

  return (
    <PageBody>
      <PageHeader
        title={<span className="font-mono">{order.trackingCode}</span>}
        meta={
          <>
            <OrderStatusBadge status={order.status} />
            {order.isDemo && <DemoDataBadge />}
          </>
        }
        description={
          <>
            Barcode <span className="font-mono text-fg">{order.barcode}</span> · registered {formatDateTime(order.createdAt)} by {order.createdBy.name}
          </>
        }
        actions={
          <>
            <Tip content="Customer WhatsApp messages arrive in Phase 6">
              <span><Button variant="secondary" disabled><MessageCircle /> WhatsApp</Button></span>
            </Tip>
            <Tip content="Printable labels arrive in a later phase">
              <span><Button variant="secondary" disabled><Printer /> Print</Button></span>
            </Tip>
          </>
        }
      />

      {/* Three independent state dimensions */}
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Lifecycle", node: <OrderStatusBadge status={order.status} />, sub: order.status === "CANCELLED" ? <ReturnStageBadge stage={order.returnStage} /> : null },
          { label: "Custody", node: <CustodyBadge custody={order.custody} />, sub: order.custodyHolder ? <span className="text-[12px] text-muted">Held by {order.custodyHolder.name}</span> : null },
          { label: "Merchant finance", node: <MerchantFinBadge status={order.merchantFinStatus} />, sub: null },
          { label: "COD", node: <CodStatusBadge status={order.codStatus} />, sub: null },
        ].map((s) => (
          <Card key={s.label} className="px-4 py-3">
            <div className="text-[11.5px] font-medium uppercase tracking-[0.05em] text-subtle">{s.label}</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {s.node}
              {s.sub}
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card>
            <CardHeader title="Recipient & delivery" />
            <div className="p-4">
              <DefinitionList
                items={[
                  { label: "Recipient", value: order.customerName },
                  {
                    label: "Phone",
                    value: (
                      <span className="inline-flex items-center gap-2">
                        <a href={`tel:${order.phone}`} className="inline-flex items-center gap-1 hover:text-primary">
                          <Phone className="size-3.5" /> {phone?.display ?? order.phone}
                        </a>
                      </span>
                    ),
                  },
                  { label: "Secondary phone", value: order.phoneAlt ? (tryNormalizePhone(order.phoneAlt)?.display ?? order.phoneAlt) : null },
                  { label: "Area", value: `${order.zone.name} · ${order.zone.region}` },
                  {
                    label: "Address",
                    value: (
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${order.address}, ${order.zone.name}, Lebanon`)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 whitespace-normal hover:text-primary"
                      >
                        <MapPin className="size-3.5 shrink-0" /> {order.address}
                      </a>
                    ),
                  },
                  { label: "City / village", value: order.city },
                  { label: "Merchant reference", value: order.externalRef },
                  { label: "Notes", value: order.notes },
                ]}
              />
            </div>
          </Card>

          <Card>
            <CardHeader title="Amounts" description="Snapshotted at registration. Changes after warehouse receipt require an audited adjustment." />
            <div className="grid divide-y divide-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="px-4 py-3.5">
                <div className="text-[12px] text-muted">COD to collect</div>
                <CurrencyDisplay amount={order.codAmount} currency={order.currency} className="mt-1 block text-[20px] font-semibold tracking-[-0.02em]" />
              </div>
              <div className="px-4 py-3.5">
                <div className="text-[12px] text-muted">Delivery fee</div>
                <CurrencyDisplay amount={order.deliveryFee} currency={order.currency} className="mt-1 block text-[20px] font-semibold tracking-[-0.02em]" />
                <div className="mt-0.5 text-[11.5px] text-subtle">{FEE_SOURCE[order.feeSource] ?? order.feeSource}</div>
              </div>
              <div className="px-4 py-3.5">
                <div className="text-[12px] text-muted">COD − fee</div>
                <span className="mt-1 block text-[20px] font-semibold tracking-[-0.02em] text-muted">{formatMoney(net, order.currency)}</span>
                <div className="mt-0.5 text-[11.5px] text-subtle">Indicative only — advances are calculated in Phase 5</div>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Handovers" description="Batches this order has been part of" />
            {order.batchItems.length ? (
              <ul className="divide-y divide-border">
                {order.batchItems.map((bi) => (
                  <li key={bi.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                    <span>
                      <span className="font-medium">{BATCH_LABEL[bi.batch.type]}</span>{" "}
                      {bi.batch.type === "PICKUP" ? (
                        <Link href={`/pickup/${bi.batch.id}`} className="font-mono text-[12px] text-muted hover:text-primary">{bi.batch.code}</Link>
                      ) : (
                        <span className="font-mono text-[12px] text-muted">{bi.batch.code}</span>
                      )}
                    </span>
                    <span className="text-[12px] text-muted">{bi.scannedAt ? `Scanned ${formatDateTime(bi.scannedAt)}` : bi.result.toLowerCase()}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-center text-[12.5px] text-subtle">Not part of any pickup, receipt or dispatch batch yet.</p>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Merchant" />
            <div className="flex items-center gap-3 px-4 py-3.5">
              <span className="grid size-9 place-items-center rounded-lg bg-surface-3 text-muted">
                <Store className="size-4" />
              </span>
              <div className="min-w-0">
                <Link href={`/merchants/${order.merchant.id}`} className="block truncate font-medium hover:text-primary">{order.merchant.name}</Link>
                <div className="text-[12px] text-muted">
                  {order.merchant.code} · {tryNormalizePhone(order.merchant.phone)?.display ?? order.merchant.phone}
                </div>
              </div>
            </div>
            <div className="border-t border-border px-4 py-3">
              <DefinitionList
                className="sm:grid-cols-1"
                items={[
                  { label: "Pickup employee", value: order.pickupAgent?.name },
                  { label: "Driver", value: order.driver ? <Link className="hover:text-primary" href={`/drivers/${order.driver.id}`}>{order.driver.name}</Link> : null },
                ]}
              />
            </div>
          </Card>

          <Card>
            <CardHeader title="Timeline" description="Append-only history of this order" />
            <div className="p-4">
              <ActivityTimeline
                items={order.events.map((e) => ({
                  id: e.id,
                  at: e.createdAt,
                  actor: e.actor?.name,
                  kind: e.type === "CREATED" ? "create" : e.dimension === "custody" ? "custody" : e.dimension === "finance" ? "finance" : "status",
                  title: e.note ?? e.type.replaceAll("_", " ").toLowerCase(),
                  description: e.fromState && e.toState ? `${e.fromState.replaceAll("_", " ").toLowerCase()} → ${e.toState.replaceAll("_", " ").toLowerCase()}` : undefined,
                }))}
              />
            </div>
          </Card>
        </div>
      </div>
    </PageBody>
  );
}
