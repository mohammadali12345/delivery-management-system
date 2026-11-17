import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleAlert, MapPin, MessageCircle, Phone, Store } from "lucide-react";
import { formatMoney } from "@/domain/money";
import { tryNormalizePhone } from "@/domain/phone";
import { waLink, WA_TEMPLATES } from "@/domain/whatsapp";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { CANCEL_REASONS, COD_DIFF_REASONS, FAILED_REASONS } from "@/server/modules/delivery/service";
import { orderScope } from "@/server/modules/orders/scope";
import { getCompany } from "@/server/modules/settings/service";
import { formatDate, formatDateTime } from "@/lib/utils";
import { CurrencyDisplay } from "@/components/app/currency";
import { OrderStatusBadge } from "@/components/app/status";
import { DeliveryPanel } from "./delivery-panel";

export const metadata = { title: "Order" };

const OUTCOME = { DELIVERED: "Delivered", FAILED: "Not delivered", POSTPONED: "Postponed", CANCEL_REQUESTED: "Cancellation requested" } as const;

export default async function DriverOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("driver_app.access");
  const { id } = await params;
  const [o, company] = await Promise.all([
    db.order.findFirst({
      where: { AND: [orderScope(actor), { id }] },
      include: {
        zone: true,
        merchant: { select: { name: true } },
        attempts: { where: { driverId: actor.id }, orderBy: { createdAt: "desc" }, take: 10 },
      },
    }),
    getCompany(),
  ]);
  if (!o) notFound();
  const phone = tryNormalizePhone(o.phone);
  const alt = o.phoneAlt ? tryNormalizePhone(o.phoneAlt) : null;
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.address}, ${o.zone.name}, Lebanon`)}`;
  const info = { ...o, merchantName: o.merchant.name };
  const waText = o.status === "ATTEMPTED" ? WA_TEMPLATES.missedYou(info, company.name, actor.name) : WA_TEMPLATES.onTheWay(info, company.name, actor.name);
  const wa = waLink(o.phone, waText);
  const withMe = o.custody === "WITH_DRIVER" && o.custodyHolderId === actor.id;
  const canAct = withMe && ["OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"].includes(o.status);

  return (
    <div className="space-y-4">
      <Link href="/driver/orders" className="inline-flex items-center gap-1 text-[13px] text-muted"><ArrowLeft className="size-4 rtl-flip" /> Orders</Link>
      <div className="rounded-xl border border-border bg-surface p-4 shadow-xs">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="font-mono text-[12px] text-muted">{o.trackingCode}</div>
            <h1 className="mt-0.5 text-[19px] font-semibold tracking-[-0.02em]">{o.customerName}</h1>
          </div>
          <OrderStatusBadge status={o.status} />
        </div>
        <div className="mt-4 rounded-lg bg-surface-2 px-3.5 py-3">
          <div className="text-[12px] text-muted">{o.status === "DELIVERED" ? "Collected" : "Collect from recipient"}</div>
          <CurrencyDisplay amount={o.status === "DELIVERED" && o.codCollected ? o.codCollected : o.codAmount} currency={o.currency} className="text-[26px] font-semibold tracking-[-0.02em]" />
          <div className="text-[11.5px] text-subtle">{o.status === "DELIVERED" ? `Delivered ${o.deliveredAt ? formatDateTime(o.deliveredAt) : ""}` : "Amount is fixed — you cannot change it"}</div>
        </div>
        <dl className="mt-4 space-y-3 text-[14px]">
          <div className="flex gap-3"><MapPin className="mt-0.5 size-4 shrink-0 text-muted" /><div><dd>{o.address}</dd><dd className="text-[12.5px] text-muted">{o.zone.name}{o.city ? ` · ${o.city}` : ""}</dd></div></div>
          <div className="flex gap-3"><Phone className="mt-0.5 size-4 shrink-0 text-muted" /><dd>{phone?.display ?? o.phone}{alt ? <span className="block text-[12.5px] text-muted">Also: <a href={`tel:${alt.e164}`} className="text-primary">{alt.display}</a></span> : null}</dd></div>
          <div className="flex gap-3"><Store className="mt-0.5 size-4 shrink-0 text-muted" /><dd>{o.merchant.name}</dd></div>
          {o.postponedUntil && o.status === "POSTPONED" && <div className="rounded-lg bg-info-soft px-3 py-2 text-[13px] text-info-fg">Postponed to {formatDate(o.postponedUntil)}</div>}
          {o.notes && <div className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[13px] text-warning-fg">{o.notes}</div>}
        </dl>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <a href={`tel:${phone?.e164 ?? o.phone}`} className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl bg-primary text-[12px] font-medium text-white active:brightness-95"><Phone className="size-5" />Call</a>
        {wa ? (
          <a href={wa} target="_blank" rel="noreferrer" className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-surface text-[12px] font-medium text-success-fg active:bg-surface-2"><MessageCircle className="size-5" />WhatsApp</a>
        ) : (
          <span className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-dashed border-border-strong text-[11.5px] text-subtle"><MessageCircle className="size-5" />Invalid number</span>
        )}
        <a href={mapUrl} target="_blank" rel="noreferrer" className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-surface text-[12px] font-medium text-primary active:bg-surface-2"><MapPin className="size-5" />Maps</a>
      </div>

      {canAct ? (
        <section>
          <h2 className="mb-2 text-[14px] font-semibold">Update delivery</h2>
          {o.cancelRequestedAt && (
            <p className="mb-2 flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[12.5px] text-warning-fg"><CircleAlert className="mt-0.5 size-4 shrink-0" />Cancellation requested: {o.cancelRequestReason}. Keep the package until operations decide.</p>
          )}
          <DeliveryPanel
            orderId={o.id}
            cod={o.codAmount.toFixed(o.currency === "LBP" ? 0 : 2)}
            currency={o.currency}
            cancelRequested={!!o.cancelRequestedAt}
            reasons={{ failed: FAILED_REASONS, cancel: CANCEL_REASONS, codDiff: COD_DIFF_REASONS }}
          />
        </section>
      ) : o.status === "CANCELLED" && withMe ? (
        <p className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger-fg">Cancelled — bring this package back to the warehouse at your next check-in.</p>
      ) : null}

      {o.attempts.length > 0 && (
        <section>
          <h2 className="mb-2 text-[14px] font-semibold">History</h2>
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {o.attempts.map((a) => (
              <li key={a.id} className="px-4 py-2.5 text-[13px]">
                <div className="flex justify-between gap-2"><span className="font-medium">{OUTCOME[a.outcome]}</span><span className="text-[12px] text-subtle">{formatDateTime(a.createdAt)}</span></div>
                <div className="text-[12.5px] text-muted">
                  {a.reason ?? ""}
                  {a.codCollected ? ` · ${formatMoney(a.codCollected.toString(), a.currency)}` : ""}
                  {a.postponedUntil ? ` · until ${formatDate(a.postponedUntil)}` : ""}
                  {a.note ? ` · ${a.note}` : ""}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
