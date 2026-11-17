import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleAlert, MapPin, Phone, Printer, Store, Truck } from "lucide-react";
import { formatMoney, toDecimal } from "@/domain/money";
import { tryNormalizePhone } from "@/domain/phone";
import { waLink, WA_TEMPLATES } from "@/domain/whatsapp";
import { getCompany } from "@/server/modules/settings/service";
import { requirePermission } from "@/server/auth/guard";
import { getOrder, orderAuditTrail } from "@/server/modules/orders/queries";
import { hasPermission } from "@/domain/permissions";
import { formatDate, formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/primitives";
import { Tip } from "@/components/ui/overlays";
import { DefinitionList, DemoDataBadge, PageBody, PageHeader } from "@/components/app/page";
import { CodStatusBadge, CustodyBadge, MerchantFinBadge, OrderStatusBadge, ReturnStageBadge } from "@/components/app/status";
import { ActivityTimeline } from "@/components/app/timeline";
import { CurrencyDisplay } from "@/components/app/currency";
import { CustodyPanel } from "@/components/app/custody-panel";
import { editPolicy } from "@/server/modules/orders/edit";
import { OrderActions } from "./order-actions";
import { CancelActions, CorrectDeliveryAction } from "./delivery-actions";
import { MissingActions } from "./missing-actions";
import { BATCH_TYPE_LABEL, batchHref, ORDER_STATUS_LABEL } from "@/lib/labels";
import { WhatsAppButton, type WaTarget } from "@/components/app/whatsapp";

export const metadata = { title: "Order details" };

const ATTEMPT_LABEL = { DELIVERED: "Delivered", FAILED: "Failed attempt", POSTPONED: "Postponed", CANCEL_REQUESTED: "Cancellation requested" } as const;

const FEE_SOURCE: Record<string, string> = { OVERRIDE: "Manual override", MERCHANT_ZONE: "Merchant + area rule", MERCHANT: "Merchant rule", ZONE: "Area rule", GLOBAL: "Default rule", SEED: "Development seed" };

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("orders.view.all");
  const { id } = await params;
  const order = await getOrder(actor, id);
  if (!order) notFound();
  const canEdit = editPolicy(actor, order).canEdit;
  const [auditTrail, company] = await Promise.all([hasPermission(actor.role, "audit.view") ? orderAuditTrail(order.id) : null, getCompany()]);
  const canCancel = hasPermission(actor.role, "orders.cancel") && ["IN_WAREHOUSE", "OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"].includes(order.status);
  const canResolveMissing = order.custody === "MISSING" && hasPermission(actor.role, "missing.resolve");
  const advanced = order.merchantFinStatus === "ADVANCE_APPROVED" || order.merchantFinStatus === "ADVANCE_PAID";
  const info = { ...order, merchantName: order.merchant.name };
  const waTargets = [
    { label: "Customer — confirm address and time", href: waLink(order.phone, WA_TEMPLATES.confirmDelivery(info, company.name)), template: "confirmDelivery" },
    ...(order.phoneAlt ? [{ label: "Customer (second phone)", href: waLink(order.phoneAlt, WA_TEMPLATES.confirmDelivery(info, company.name)), template: "confirmDeliveryAlt" }] : []),
    { label: `Merchant — update on this order`, href: waLink(order.merchant.phone, WA_TEMPLATES.merchantOrderUpdate({ ...info, status: ORDER_STATUS_LABEL[order.status].toLowerCase() }, company.name)), template: "merchantOrderUpdate" },
    ...(order.driver?.phone ? [{ label: `Driver — ${order.driver.name}`, href: waLink(order.driver.phone, `${order.trackingCode} · ${order.customerName} · ${order.address}`), template: "driverOrder" }] : []),
  ].filter((t): t is WaTarget => !!t.href);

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
            <OrderActions
              id={order.id}
              canEdit={canEdit}
              canVoid={canEdit && order.status === "REGISTERED" && order.custody === "AT_MERCHANT"}
              pendingValidation={canEdit && order.status === "PENDING_VALIDATION"}
            />
            {order.status === "DELIVERED" && order.codStatus !== "SETTLED" && hasPermission(actor.role, "delivery.correct") && <CorrectDeliveryAction id={order.id} driver={order.driver?.name ?? null} />}
            {canResolveMissing && <MissingActions id={order.id} holder={order.custodyHolder?.name ?? null} alreadyAdvanced={advanced} />}
            {canCancel && order.custody !== "MISSING" && <CancelActions id={order.id} request={order.cancelRequestReason} alreadyAdvanced={advanced} />}
            <WhatsAppButton targets={waTargets} entity={{ type: "Order", id: order.id }} />
          </>
        }
      />

      {(order.cancelRequestedAt || order.codDiscrepancy || order.assignedBatch || order.custody === "MISSING" || order.custody === "LOST") && (
        <div className="mb-4 space-y-2">
          {(order.custody === "MISSING" || order.custody === "LOST") && (
            <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-4 py-2.5 text-[13px] text-danger-fg">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>
                {order.custody === "MISSING"
                  ? <>Missing{order.custodyHolder ? <> — last held by <b>{order.custodyHolder.name}</b></> : null}. Scanning it in a warehouse receipt or driver check-in records it as found; an operations manager can also mark it found or declare it lost.</>
                  : <>Declared lost{order.custodyHolder ? <> — attributed to <b>{order.custodyHolder.name}</b></> : null}. See the timeline for who decided and why.</>}
              </span>
            </div>
          )}
          {order.cancelRequestedAt && (
            <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-soft px-4 py-2.5 text-[13px] text-warning-fg">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>Cancellation requested by {order.cancelRequestedBy?.name ?? "the driver"} on {formatDateTime(order.cancelRequestedAt)}: <b>{order.cancelRequestReason}</b>. Waiting for an operations decision.</span>
            </div>
          )}
          {order.codDiscrepancy && (
            <div className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-4 py-2.5 text-[13px] text-danger-fg">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>COD discrepancy: expected {formatMoney(order.codAmount.toString(), order.currency)}, driver collected {order.codCollected ? formatMoney(order.codCollected.toString(), order.currency) : "—"}. Needs review (how it is settled with the merchant is open question #9).</span>
            </div>
          )}
          {order.assignedBatch && (
            <div className="flex items-start gap-2 rounded-lg border border-border bg-surface px-4 py-2.5 text-[13px]">
              <Truck className="mt-0.5 size-4 shrink-0 text-muted" />
              <span>In dispatch run <Link href={`/dispatch/${order.assignedBatch.id}`} className="font-mono hover:text-primary">{order.assignedBatch.code}</Link> for {order.assignedBatch.assignee?.name}{order.custody === "AT_WAREHOUSE" ? " — waiting for its loading scan" : ""}.</span>
            </div>
          )}
        </div>
      )}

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

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 [&>*]:min-w-0">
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
            <CardHeader title="Amounts" description="Snapshotted at registration. After collection, changes need a reason and are audited; after an advance, a financial adjustment." />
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
                <div className="mt-0.5 text-[11.5px] text-subtle">Indicative — the advance is calculated in Accounting</div>
              </div>
            </div>
          </Card>

          <CustodyPanel order={order} />

          {order.attempts.length > 0 && (
            <Card className="overflow-hidden">
              <CardHeader title="Delivery attempts" description="What drivers recorded, newest first" />
              <ul className="divide-y divide-border">
                {order.attempts.map((a) => (
                  <li key={a.id} className="px-4 py-2.5 text-[13px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{ATTEMPT_LABEL[a.outcome]}</span>
                      {a.reason && <span className="text-muted">· {a.reason}</span>}
                      <span className="ms-auto tabular text-[12px] text-subtle">{formatDateTime(a.createdAt)}</span>
                    </div>
                    <div className="mt-0.5 text-[12.5px] text-muted">
                      {a.driver.name}
                      {a.recordedBy.name !== a.driver.name ? ` (recorded by ${a.recordedBy.name})` : ""}
                      {a.outcome === "DELIVERED" && a.codCollected ? ` · collected ${formatMoney(a.codCollected.toString(), a.currency)}` : ""}
                      {a.postponedUntil ? ` · new date ${formatDate(a.postponedUntil)}` : ""}
                      {a.note ? ` · ${a.note}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardHeader title="Handovers" description="Batches this order has been part of" />
            {order.batchItems.length ? (
              <ul className="divide-y divide-border">
                {order.batchItems.map((bi) => {
                  const href = batchHref(bi.batch);
                  return (
                    <li key={bi.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                      <span>
                        <span className="font-medium">{BATCH_TYPE_LABEL[bi.batch.type]}</span>{" "}
                        {href ? (
                          <Link href={href} className="font-mono text-[12px] text-muted hover:text-primary">{bi.batch.code}</Link>
                        ) : (
                          <span className="font-mono text-[12px] text-muted">{bi.batch.code}</span>
                        )}
                        {!bi.expected && <span className="ms-2 text-[11.5px] text-warning-fg">not on expected list</span>}
                      </span>
                      <span className="text-[12px] text-muted">{bi.scannedAt ? `Scanned ${formatDateTime(bi.scannedAt)}` : bi.result === "MISSING" ? "Not scanned" : "Expected"}</span>
                    </li>
                  );
                })}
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

          {auditTrail && (
            <Card className="overflow-hidden">
              <CardHeader title="Audit history" description="Privileged actions on this order (internal)" />
              {auditTrail.length ? (
                <ul className="divide-y divide-border">
                  {auditTrail.map((a) => (
                    <li key={a.id} className="px-4 py-2 text-[12.5px]">
                      <div className="flex justify-between gap-2">
                        <span className="font-mono text-[12px]">{a.action}</span>
                        <span className="tabular text-subtle">{formatDateTime(a.createdAt)}</span>
                      </div>
                      <div className="text-muted">{a.actor?.name ?? "System"}{auditSummary(a.after)}</div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-6 text-center text-[12.5px] text-subtle">No audited actions.</p>
              )}
            </Card>
          )}
        </div>
      </div>
    </PageBody>
  );
}

function auditSummary(after: unknown) {
  if (!after || typeof after !== "object") return "";
  const a = after as Record<string, unknown>;
  if (Array.isArray(a.changed)) return ` · changed ${a.changed.join(", ")}`;
  if (typeof a.reason === "string") return ` · ${a.reason}`;
  return "";
}
