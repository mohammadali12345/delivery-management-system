import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleAlert, Hand, MapPin, Phone, ScanLine, Store, Truck } from "lucide-react";
import { formatMoney, toDecimal } from "@/domain/money";
import { tryNormalizePhone } from "@/domain/phone";
import { waLink, WA_TEMPLATES } from "@/domain/whatsapp";
import { hasPermission } from "@/domain/permissions";
import { SCAN_RESULT_META } from "@/domain/scan-results";
import { getCompany } from "@/server/modules/settings/service";
import { requirePermission } from "@/server/auth/guard";
import { getOrder, orderAuditTrail } from "@/server/modules/orders/queries";
import { editPolicy } from "@/server/modules/orders/edit";
import { BATCH_TYPE_LABEL, batchHref, ORDER_STATUS_LABEL } from "@/lib/labels";
import { cn, formatDate, formatDateTime, formatRelative } from "@/lib/utils";
import { COD_STATUS, CUSTODY, MERCHANT_FIN, ORDER_STATUS, RETURN_STAGE } from "@/components/app/status";
import { DemoDataBadge } from "@/components/app/page";
import { WhatsAppButton, type WaTarget } from "@/components/app/whatsapp";
import { OrderActions } from "@/app/(app)/orders/[id]/order-actions";
import { CancelActions, CorrectDeliveryAction } from "@/app/(app)/orders/[id]/delivery-actions";
import { MissingActions } from "@/app/(app)/orders/[id]/missing-actions";
import { Money, Page, Panel, Stamp, TONE_FROM_V1, type Tone } from "@/components/v2/ui";
import { Reveal, WaybillCode } from "@/components/v2/motion";
import { Journey, PersonChip, RouteTimeline, stepOf, type RouteEvent } from "@/components/v2/shipment";

export const metadata = { title: "Shipment (preview)" };

const ATTEMPT: Record<string, { label: string; tone: RouteEvent["tone"] }> = {
  DELIVERED: { label: "Delivered", tone: "good" },
  FAILED: { label: "Failed attempt", tone: "bad" },
  POSTPONED: { label: "Postponed", tone: "warn" },
  CANCEL_REQUESTED: { label: "Cancellation requested", tone: "warn" },
};
const FEE_SOURCE: Record<string, string> = { OVERRIDE: "Manual override", MERCHANT_ZONE: "Merchant + area rule", MERCHANT: "Merchant rule", ZONE: "Area rule", GLOBAL: "Default rule", SEED: "Development seed" };
const SCAN_TONE: Record<string, Tone> = { ok: "good", warn: "warn", error: "bad" };
const words = (s: string) => s.replaceAll("_", " ").toLowerCase();

function Alert({ tone, icon: Icon, children }: { tone: "bad" | "warn" | "neutral"; icon: typeof CircleAlert; children: React.ReactNode }) {
  return (
    <div className={cn("wb-card flex items-start gap-3 overflow-hidden px-4 py-3 text-body", tone === "bad" ? "bg-danger-soft text-danger-fg" : tone === "warn" ? "bg-warning-soft text-warning-fg" : "")} style={{ boxShadow: `inset 3px 0 0 ${tone === "bad" ? "var(--status-critical)" : tone === "warn" ? "var(--status-warning)" : "var(--border-strong)"}, var(--shadow-xs)` }}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function BatchLink({ batch }: { batch: { id: string; code: string; type: keyof typeof BATCH_TYPE_LABEL } | null }) {
  if (!batch) return null;
  const href = batchHref(batch);
  return href ? <Link href={href} className="wb-code hover:text-primary">{batch.code}</Link> : <span className="wb-code">{batch.code}</span>;
}

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={cn("min-w-0", wide && "sm:col-span-2")}>
      <dt className="wb-eyebrow">{label}</dt>
      <dd className="mt-1 text-body">{children ?? <span className="text-subtle">—</span>}</dd>
    </div>
  );
}

export default async function PreviewOrderDetail({ params }: { params: Promise<{ id: string }> }) {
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
  const exception = order.custody === "MISSING" || order.custody === "LOST";
  const cancelled = order.status === "CANCELLED";
  const delivered = order.status === "DELIVERED";

  // Journey: five stations with the time each was reached (from the order's own timestamps).
  const reachedAt = [order.createdAt, order.pickedUpAt, order.receivedAt, order.dispatchedAt, order.deliveredAt];
  const lastReached = reachedAt.reduce<number>((acc, t, i) => (t ? i : acc), 0);
  const current = stepOf(order.status) >= 0 ? stepOf(order.status) : lastReached;
  const holder = order.custodyHolder?.name;
  const where = `${CUSTODY[order.custody].label}${holder ? ` · ${holder}` : ""}`;
  const stops = [
    { key: "registered", label: "Registered", at: order.createdAt, note: current === 0 && !cancelled ? `At ${order.merchant.name}` : undefined },
    { key: "picked", label: "Picked up", at: order.pickedUpAt, note: current === 1 && holder ? `With ${holder}` : undefined },
    { key: "warehouse", label: "At warehouse", at: order.receivedAt, note: current === 2 && order.assignedBatch ? <>Assigned to <span className="wb-code">{order.assignedBatch.code}</span></> : undefined },
    { key: "out", label: "Out for delivery", at: order.dispatchedAt, note: current === 3 ? (order.driver ? `With ${order.driver.name}${order.attemptCount ? ` · ${order.attemptCount} attempt${order.attemptCount === 1 ? "" : "s"}` : ""}` : undefined) : undefined },
    { key: "delivered", label: "Delivered", at: order.deliveredAt, note: delivered && order.codCollected ? <>Collected {formatMoney(order.codCollected.toString(), order.currency)}</> : undefined },
  ];
  if (cancelled) stops[current] = { ...stops[current]!, note: <>Cancelled{order.cancelledAt ? ` ${formatDate(order.cancelledAt)}` : ""} · {RETURN_STAGE[order.returnStage].label}</> };
  if (exception) stops[current] = { ...stops[current]!, note: <>{order.custody === "LOST" ? "Declared lost" : "Missing"}{holder ? ` · last with ${holder}` : ""}</> };

  const lifecycle = ORDER_STATUS[order.status];
  const states = [
    { label: "Lifecycle", meta: lifecycle, extra: cancelled ? RETURN_STAGE[order.returnStage] : null },
    { label: "Custody", meta: CUSTODY[order.custody], extra: null },
    { label: "Merchant finance", meta: MERCHANT_FIN[order.merchantFinStatus], extra: null },
    { label: "COD", meta: COD_STATUS[order.codStatus], extra: null },
  ];

  const latest = order.custodyEvents[0];
  const lastScan = order.scanEvents[0];

  const custodyEvents: RouteEvent[] = order.custodyEvents.map((e) => ({
    id: e.id,
    at: e.createdAt,
    tone: e.toCustody === "MISSING" || e.toCustody === "LOST" ? "bad" : e.toCustody === "DELIVERED_TO_RECIPIENT" ? "good" : "accent",
    title: <>{e.fromCustody ? CUSTODY[e.fromCustody].label : "Registered"} <span className="text-subtle">→</span> {CUSTODY[e.toCustody].label}{e.toHolder ? <span className="font-normal text-muted"> · {e.toHolder.name}</span> : null}</>,
    detail: <>{e.batch && e.reason.includes(e.batch.code) ? e.reason.replace(` · ${e.batch.code}`, "") : e.reason}{e.batch && <> · <BatchLink batch={e.batch} /></>}</>,
    actor: e.actor.name,
  }));
  const timeline: RouteEvent[] = order.events.map((e) => ({
    id: e.id,
    at: e.createdAt,
    actor: e.actor?.name,
    tone: e.type === "CREATED" ? "accent" : e.toState === "DELIVERED" ? "good" : ["CANCELLED", "MISSING", "LOST", "VOIDED"].includes(e.toState ?? "") ? "bad" : e.dimension === "custody" ? "accent" : "neutral",
    title: e.note ?? words(e.type),
    detail: e.fromState && e.toState ? `${words(e.fromState)} → ${words(e.toState)}` : undefined,
  }));
  const attempts: RouteEvent[] = order.attempts.map((a) => ({
    id: a.id,
    at: a.createdAt,
    tone: ATTEMPT[a.outcome]?.tone,
    title: <>{ATTEMPT[a.outcome]?.label ?? words(a.outcome)}{a.reason && <span className="font-normal text-muted"> · {a.reason}</span>}</>,
    detail: (
      <>
        {a.driver.name}
        {a.recordedBy.name !== a.driver.name ? ` (recorded by ${a.recordedBy.name})` : ""}
        {a.outcome === "DELIVERED" && a.codCollected ? ` · collected ${formatMoney(a.codCollected.toString(), a.currency)}` : ""}
        {a.postponedUntil ? ` · new date ${formatDate(a.postponedUntil)}` : ""}
        {a.note ? ` · ${a.note}` : ""}
      </>
    ),
  }));

  return (
    <Page>
      {/* Header */}
      <Reveal index={0}>
        <Link href="/preview/orders" className="mb-4 inline-flex items-center gap-1.5 text-meta font-medium text-muted transition-colors hover:text-fg">
          <ArrowLeft className="size-3.5 rtl-flip" aria-hidden /> Shipments
        </Link>
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <WaybillCode code={order.trackingCode} size="lg" />
              <Stamp tone={TONE_FROM_V1[lifecycle.tone]} icon={lifecycle.icon} animate>{lifecycle.label}</Stamp>
              {order.isDemo && <DemoDataBadge />}
            </div>
            <h1 className="mt-3 text-h2 font-semibold tracking-[-0.025em]">{order.customerName}</h1>
            <p className="mt-1 text-body text-muted">
              {order.zone.name} · {order.zone.region} · for <Link href={`/merchants/${order.merchant.id}`} className="font-medium text-fg hover:text-primary">{order.merchant.name}</Link>
              <span className="text-subtle"> · barcode <span className="wb-code text-muted">{order.barcode}</span> · registered {formatDateTime(order.createdAt)} by {order.createdBy.name}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <OrderActions id={order.id} canEdit={canEdit} canVoid={canEdit && order.status === "REGISTERED" && order.custody === "AT_MERCHANT"} pendingValidation={canEdit && order.status === "PENDING_VALIDATION"} />
            {order.status === "DELIVERED" && order.codStatus !== "SETTLED" && hasPermission(actor.role, "delivery.correct") && <CorrectDeliveryAction id={order.id} driver={order.driver?.name ?? null} />}
            {canResolveMissing && <MissingActions id={order.id} holder={order.custodyHolder?.name ?? null} alreadyAdvanced={advanced} />}
            {canCancel && order.custody !== "MISSING" && <CancelActions id={order.id} request={order.cancelRequestReason} alreadyAdvanced={advanced} />}
            <WhatsAppButton targets={waTargets} entity={{ type: "Order", id: order.id }} />
          </div>
        </div>
      </Reveal>

      {/* Alerts */}
      {(order.cancelRequestedAt || order.codDiscrepancy || order.assignedBatch || exception) && (
        <Reveal index={1} className="mb-5 space-y-2">
          {exception && (
            <Alert tone="bad" icon={CircleAlert}>
              {order.custody === "MISSING"
                ? <>Missing{holder ? <> — last held by <b>{holder}</b></> : null}. Scanning it in a warehouse receipt or driver check-in records it as found; an operations manager can also mark it found or declare it lost.</>
                : <>Declared lost{holder ? <> — attributed to <b>{holder}</b></> : null}. The timeline shows who decided and why.</>}
            </Alert>
          )}
          {order.cancelRequestedAt && (
            <Alert tone="warn" icon={Hand}>
              Cancellation requested by {order.cancelRequestedBy?.name ?? "the driver"} on {formatDateTime(order.cancelRequestedAt)}: <b>{order.cancelRequestReason}</b>. Waiting for an operations decision.
            </Alert>
          )}
          {order.codDiscrepancy && (
            <Alert tone="bad" icon={CircleAlert}>
              COD difference: expected {formatMoney(order.codAmount.toString(), order.currency)}, driver collected {order.codCollected ? formatMoney(order.codCollected.toString(), order.currency) : "—"}. Needs review (how it is settled with the merchant is open question #9).
            </Alert>
          )}
          {order.assignedBatch && (
            <Alert tone="neutral" icon={Truck}>
              In dispatch run <Link href={`/dispatch/${order.assignedBatch.id}`} className="wb-code font-medium hover:text-primary">{order.assignedBatch.code}</Link> for {order.assignedBatch.assignee?.name}{order.custody === "AT_WAREHOUSE" ? " — waiting for its loading scan" : ""}.
            </Alert>
          )}
        </Reveal>
      )}

      {/* Journey + the four independent states */}
      <Reveal index={2}>
        <section className="wb-card wb-raised overflow-hidden" aria-label="Journey">
          <div className="flex flex-col gap-4 border-b border-border px-4 py-4 sm:px-6 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <div className="wb-eyebrow mb-1">Where it is now</div>
              <div className={cn("text-lead font-semibold tracking-[-0.015em]", exception && "text-danger-fg")}>{where}</div>
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
              {states.map((s) => (
                <div key={s.label} className="min-w-0">
                  <dt className="wb-eyebrow mb-1.5">{s.label}</dt>
                  <dd className="flex flex-wrap gap-1.5">
                    <Stamp tone={TONE_FROM_V1[s.meta.tone]} icon={s.meta.icon}>{s.meta.label}</Stamp>
                    {s.extra && <Stamp tone={TONE_FROM_V1[s.extra.tone]} icon={s.extra.icon}>{s.extra.label}</Stamp>}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="px-4 py-5 sm:px-6">
            <Journey stops={stops} current={current} state={exception ? "exception" : cancelled ? "returned" : delivered ? "delivered" : "normal"} />
          </div>
        </section>
      </Reveal>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3 [&>*]:min-w-0">
        <Reveal index={3} className="space-y-5 xl:col-span-2">
          <Panel eyebrow="Recipient" title="Delivery details">
            <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <Field label="Recipient"><span className="text-ui font-medium">{order.customerName}</span></Field>
              <Field label="Phone">
                <a href={`tel:${order.phone}`} className="wb-num inline-flex items-center gap-1.5 hover:text-primary"><Phone className="size-3.5 text-subtle" aria-hidden /> {phone?.display ?? order.phone}</a>
                {order.phoneAlt && <div className="wb-num mt-0.5 text-meta text-muted">Alt. {tryNormalizePhone(order.phoneAlt)?.display ?? order.phoneAlt}</div>}
              </Field>
              <Field label="Address" wide>
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${order.address}, ${order.zone.name}, Lebanon`)}`} target="_blank" rel="noreferrer" className="inline-flex items-start gap-1.5 hover:text-primary">
                  <MapPin className="mt-0.5 size-3.5 shrink-0 text-subtle" aria-hidden /> <span>{order.address}{order.city ? `, ${order.city}` : ""}</span>
                </a>
              </Field>
              <Field label="Area">{order.zone.name} · {order.zone.region}</Field>
              <Field label="Merchant reference">{order.externalRef ? <span className="wb-code">{order.externalRef}</span> : null}</Field>
              {order.notes && <Field label="Notes" wide><span className="text-muted">{order.notes}</span></Field>}
            </dl>
          </Panel>

          <Panel eyebrow="Money" title="Amounts" description="Snapshotted at registration. After collection, changes need a reason and are audited; after an advance, a financial adjustment.">
            <div className="grid gap-px overflow-hidden rounded-[var(--r-md)] border border-border bg-border sm:grid-cols-3">
              <div className="bg-surface px-4 py-3.5">
                <div className="wb-eyebrow">COD to collect</div>
                <div className="mt-2"><Money amount={order.codAmount} currency={order.currency} size="lg" /></div>
                {order.codCollected && <div className="mt-1 text-meta text-muted">Collected {formatMoney(order.codCollected.toString(), order.currency)}</div>}
              </div>
              <div className="bg-surface px-4 py-3.5">
                <div className="wb-eyebrow">Delivery fee</div>
                <div className="mt-2"><Money amount={order.deliveryFee} currency={order.currency} size="lg" /></div>
                <div className="mt-1 text-meta text-subtle">{FEE_SOURCE[order.feeSource] ?? order.feeSource}</div>
              </div>
              <div className="bg-surface-2 px-4 py-3.5">
                <div className="wb-eyebrow">COD − fee</div>
                <div className="mt-2 text-muted"><Money amount={net.toString()} currency={order.currency} size="lg" className="text-muted" /></div>
                <div className="mt-1 text-meta text-subtle">Indicative — the advance is calculated in Accounting</div>
              </div>
            </div>
          </Panel>

          <Panel eyebrow="Custody" title="Who has it" description="Where the package physically is. Changed only by recorded scans.">
            <dl className="grid gap-px overflow-hidden rounded-[var(--r-md)] border border-border bg-border sm:grid-cols-2 xl:grid-cols-4">
              {[
                { k: "Location", v: <Stamp tone={TONE_FROM_V1[CUSTODY[order.custody].tone]} icon={CUSTODY[order.custody].icon}>{CUSTODY[order.custody].label}</Stamp> },
                { k: "Custodian", v: holder ?? (order.custody === "AT_WAREHOUSE" ? "Warehouse" : order.custody === "AT_MERCHANT" ? "Merchant" : "—") },
                { k: "Previous", v: latest?.fromCustody ? `${latest.fromHolder?.name ?? CUSTODY[latest.fromCustody].label}` : "—" },
                {
                  k: "Last scan",
                  v: lastScan ? (
                    <span className="flex flex-col">
                      <span>{formatRelative(lastScan.createdAt)} · {lastScan.user.name}</span>
                      <span className="text-meta text-muted">{SCAN_RESULT_META[lastScan.result].label}{lastScan.batch ? <> · <BatchLink batch={lastScan.batch} /></> : null}</span>
                    </span>
                  ) : "Never scanned",
                },
              ].map((x) => (
                <div key={x.k} className="bg-surface px-4 py-3">
                  <dt className="wb-eyebrow">{x.k}</dt>
                  <dd className="mt-1.5 text-body">{x.v}</dd>
                </div>
              ))}
            </dl>
            <h3 className="wb-eyebrow mb-3 mt-6">Custody history · newest first</h3>
            <RouteTimeline events={custodyEvents} empty="No custody records." />
          </Panel>

          {attempts.length > 0 && (
            <Panel eyebrow="Delivery" title="Attempts" description="What drivers recorded, newest first">
              <RouteTimeline events={attempts} />
            </Panel>
          )}

          <Panel eyebrow="Scans" title="Scan history" description="All scans of this package, including duplicates and rejected scans" bodyClassName="px-0 sm:px-0 pb-1 sm:pb-1">
            {order.scanEvents.length ? (
              <ul className="divide-y divide-border">
                {order.scanEvents.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-meta sm:px-5">
                    <ScanLine className="size-3.5 text-subtle" aria-hidden />
                    <Stamp tone={SCAN_TONE[SCAN_RESULT_META[s.result].tone] ?? "neutral"}>{SCAN_RESULT_META[s.result].label}</Stamp>
                    <span className="min-w-0 flex-1 truncate text-muted">
                      {s.batch ? <>{BATCH_TYPE_LABEL[s.batch.type]} <BatchLink batch={s.batch} /></> : "Lookup"} · {s.user.name}
                      {s.message ? ` · ${s.message}` : ""}
                    </span>
                    <span className="wb-num text-subtle">{formatDateTime(s.createdAt)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-center text-meta text-subtle">Not scanned yet.</p>
            )}
          </Panel>

          <Panel eyebrow="Handovers" title="Batches" description="Pickup, receipt, dispatch and return batches this package has been part of" bodyClassName="px-0 sm:px-0 pb-1 sm:pb-1">
            {order.batchItems.length ? (
              <ul className="divide-y divide-border">
                {order.batchItems.map((bi) => (
                  <li key={bi.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-body sm:px-5">
                    <span>
                      <span className="font-medium">{BATCH_TYPE_LABEL[bi.batch.type]}</span> <BatchLink batch={bi.batch} />
                      {!bi.expected && <span className="ms-2 text-meta text-warning-fg">not on expected list</span>}
                    </span>
                    <span className="wb-num text-meta text-muted">{bi.scannedAt ? `Scanned ${formatDateTime(bi.scannedAt)}` : bi.result === "MISSING" ? "Not scanned" : "Expected"}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-center text-meta text-subtle">Not part of any pickup, receipt or dispatch batch yet.</p>
            )}
          </Panel>
        </Reveal>

        <Reveal index={4} className="space-y-5">
          <Panel eyebrow="People" title="Responsible">
            <ul className="space-y-3.5">
              <li className="flex items-center gap-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-surface-3 text-muted"><Store className="size-4" aria-hidden /></span>
                <div className="min-w-0">
                  <Link href={`/merchants/${order.merchant.id}`} className="block truncate font-medium hover:text-primary">{order.merchant.name}</Link>
                  <div className="wb-num text-meta text-muted">{order.merchant.code} · {tryNormalizePhone(order.merchant.phone)?.display ?? order.merchant.phone}</div>
                </div>
              </li>
              <li><PersonChip size="md" name={order.pickupAgent?.name} role="Pickup employee" /></li>
              <li>
                {order.driver ? (
                  <Link href={`/drivers/${order.driver.id}`} className="block hover:text-primary"><PersonChip size="md" name={order.driver.name} role="Driver" /></Link>
                ) : (
                  <span className="text-meta text-subtle">No driver assigned yet</span>
                )}
              </li>
            </ul>
          </Panel>

          <Panel eyebrow="Timeline" title="History" description="Append-only record of this order">
            <RouteTimeline events={timeline} />
          </Panel>

          {auditTrail && (
            <Panel eyebrow="Audit" title="Privileged actions" description="Internal record" bodyClassName="px-0 sm:px-0 pb-1 sm:pb-1">
              {auditTrail.length ? (
                <ul className="divide-y divide-border">
                  {auditTrail.map((a) => (
                    <li key={a.id} className="px-4 py-2.5 text-meta sm:px-5">
                      <div className="flex justify-between gap-2">
                        <span className="wb-code">{a.action}</span>
                        <span className="wb-num text-subtle">{formatDateTime(a.createdAt)}</span>
                      </div>
                      <div className="text-muted">{a.actor?.name ?? "System"}{auditSummary(a.after)}</div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-6 text-center text-meta text-subtle">No audited actions.</p>
              )}
            </Panel>
          )}
        </Reveal>
      </div>
    </Page>
  );
}

function auditSummary(after: unknown) {
  if (!after || typeof after !== "object") return "";
  const a = after as Record<string, unknown>;
  if (Array.isArray(a.changed)) return ` · changed ${a.changed.join(", ")}`;
  if (typeof a.reason === "string") return ` · ${a.reason}`;
  return "";
}
