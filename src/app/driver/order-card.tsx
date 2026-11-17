import Link from "next/link";
import { ChevronRight, MapPin, Phone } from "lucide-react";
import type { Currency, OrderStatus } from "@/generated/prisma/enums";
import { tryNormalizePhone } from "@/domain/phone";
import { CurrencyDisplay } from "@/components/app/currency";
import { OrderStatusBadge } from "@/components/app/status";
import { formatDate } from "@/lib/utils";

export type DriverOrder = {
  id: string; trackingCode: string; customerName: string; phone: string; address: string; status: OrderStatus;
  codAmount: { toString(): string }; currency: Currency; zone: { name: string }; merchant: { name: string };
  postponedUntil?: Date | null; cancelRequestedAt?: Date | null; attemptCount?: number;
};

export function DriverOrderCard({ o }: { o: DriverOrder }) {
  return (
    <li className="overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
      <Link href={`/driver/orders/${o.id}`} className="block px-4 pb-3 pt-3.5 active:bg-surface-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold">{o.customerName}</div>
            <div className="mt-0.5 flex items-center gap-1 text-[12.5px] text-muted"><MapPin className="size-3.5 shrink-0" /><span className="truncate">{o.zone.name} · {o.address}</span></div>
          </div>
          <ChevronRight className="mt-1 size-5 shrink-0 text-subtle rtl-flip" />
        </div>
        <div className="mt-3 flex items-center justify-between">
          <span className="flex flex-wrap items-center gap-1.5">
            <OrderStatusBadge status={o.status} />
            {o.status === "POSTPONED" && o.postponedUntil && <span className="text-[11.5px] text-muted">to {formatDate(o.postponedUntil)}</span>}
            {o.cancelRequestedAt && <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning-fg">Cancel requested</span>}
            {!!o.attemptCount && o.status !== "DELIVERED" && <span className="text-[11.5px] text-muted">{o.attemptCount} attempt{o.attemptCount > 1 ? "s" : ""}</span>}
          </span>
          <CurrencyDisplay amount={o.codAmount} currency={o.currency} className="text-[16px] font-semibold" />
        </div>
      </Link>
      <div className="grid grid-cols-2 border-t border-border text-[13px] font-medium">
        <a href={`tel:${o.phone}`} className="flex h-11 items-center justify-center gap-1.5 text-primary active:bg-surface-2"><Phone className="size-4" /> Call</a>
        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${o.address}, ${o.zone.name}, Lebanon`)}`} target="_blank" rel="noreferrer" className="flex h-11 items-center justify-center gap-1.5 border-s border-border text-primary active:bg-surface-2"><MapPin className="size-4" /> Map</a>
      </div>
      <span className="sr-only">{tryNormalizePhone(o.phone)?.display}</span>
    </li>
  );
}
