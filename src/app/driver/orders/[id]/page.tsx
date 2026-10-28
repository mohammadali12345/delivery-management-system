import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleCheck, Clock, MapPin, MessageCircle, Phone, RotateCcw, Store, Undo2 } from "lucide-react";
import { tryNormalizePhone } from "@/domain/phone";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { orderScope } from "@/server/modules/orders/scope";
import { CurrencyDisplay } from "@/components/app/currency";
import { OrderStatusBadge } from "@/components/app/status";

export const metadata = { title: "Order" };

export default async function DriverOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("driver_app.access");
  const { id } = await params;
  const o = await db.order.findFirst({ where: { AND: [orderScope(actor), { id }] }, include: { zone: true, merchant: { select: { name: true } } } });
  if (!o) notFound();
  const phone = tryNormalizePhone(o.phone);
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.address}, ${o.zone.name}, Lebanon`)}`;
  const actions = [
    { label: "Delivered", Icon: CircleCheck, cls: "bg-success text-white" },
    { label: "Attempted", Icon: RotateCcw, cls: "bg-surface text-fg border border-border" },
    { label: "Postpone", Icon: Clock, cls: "bg-surface text-fg border border-border" },
    { label: "Return", Icon: Undo2, cls: "bg-surface text-danger-fg border border-border" },
  ];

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
          <div className="text-[12px] text-muted">Collect from recipient</div>
          <CurrencyDisplay amount={o.codAmount} currency={o.currency} className="text-[26px] font-semibold tracking-[-0.02em]" />
          <div className="text-[11.5px] text-subtle">Amount is fixed — you cannot change it</div>
        </div>
        <dl className="mt-4 space-y-3 text-[14px]">
          <div className="flex gap-3"><MapPin className="mt-0.5 size-4 shrink-0 text-muted" /><div><dd>{o.address}</dd><dd className="text-[12.5px] text-muted">{o.zone.name}{o.city ? ` · ${o.city}` : ""}</dd></div></div>
          <div className="flex gap-3"><Phone className="mt-0.5 size-4 shrink-0 text-muted" /><dd>{phone?.display ?? o.phone}</dd></div>
          <div className="flex gap-3"><Store className="mt-0.5 size-4 shrink-0 text-muted" /><dd>{o.merchant.name}</dd></div>
          {o.notes && <div className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[13px] text-warning-fg">{o.notes}</div>}
        </dl>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <a href={`tel:${o.phone}`} className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl bg-primary text-[12px] font-medium text-white active:brightness-95"><Phone className="size-5" />Call</a>
        <a href={mapUrl} target="_blank" rel="noreferrer" className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-surface text-[12px] font-medium text-primary active:bg-surface-2"><MapPin className="size-5" />Maps</a>
        <button disabled className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl border border-dashed border-border-strong text-[12px] font-medium text-subtle" title="Arrives in Phase 6"><MessageCircle className="size-5" />WhatsApp</button>
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[14px] font-semibold">Update delivery</h2>
          <span className="rounded-full border border-dashed border-border-strong px-2 py-0.5 text-[11px] text-muted">Phase 4</span>
        </div>
        <div className="grid grid-cols-2 gap-2 opacity-60">
          {actions.map(({ label, Icon, cls }) => (
            <button key={label} disabled className={`flex h-14 items-center justify-center gap-2 rounded-xl text-[14px] font-semibold ${cls}`}><Icon className="size-5" />{label}</button>
          ))}
        </div>
        <p className="mt-2 text-[12px] text-muted">Delivery actions are switched on with the delivery workflow in Phase 4.</p>
      </div>
    </div>
  );
}
