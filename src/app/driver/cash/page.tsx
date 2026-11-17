import Link from "next/link";
import { Banknote, CircleAlert } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { driverCashOrders, driverToday } from "@/server/modules/drivers/app-queries";
import { formatDateTime } from "@/lib/utils";
import { CurrencyDisplay } from "@/components/app/currency";
import { EmptyState } from "@/components/app/page";

export const metadata = { title: "Cash" };

export default async function DriverCash() {
  const actor = await requirePermission("driver_app.access");
  const [{ codHeld }, orders] = await Promise.all([driverToday(actor), driverCashOrders(actor)]);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Cash</h1>
        <p className="text-[13px] text-muted">Cash you collected that has not been handed to accounting yet. USD and LBP are counted separately.</p>
      </div>
      {codHeld.length ? (
        <ul className="space-y-2.5">
          {codHeld.map((c) => (
            <li key={c.currency} className="flex items-center justify-between rounded-xl border border-border bg-surface px-4 py-3.5 shadow-xs">
              <div><div className="text-[13px] font-medium">{c.currency}</div><div className="text-[12px] text-muted">{c.count} delivered orders</div></div>
              <CurrencyDisplay amount={c.amount} currency={c.currency} className="text-[18px] font-semibold" />
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-border bg-surface"><EmptyState compact icon={Banknote} title="No cash to hand over" /></div>
      )}
      {orders.length > 0 && (
        <section>
          <h2 className="mb-2 text-[14px] font-semibold">Deliveries in this cash</h2>
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {orders.map((o) => (
              <li key={o.id}>
                <Link href={`/driver/orders/${o.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px] active:bg-surface-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{o.customerName}</span>
                    <span className="block text-[12px] text-muted">{o.trackingCode} · {o.deliveredAt ? formatDateTime(o.deliveredAt) : ""}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {o.codDiscrepancy && <CircleAlert className="size-4 text-warning" aria-label="Amount differs from COD" />}
                    <CurrencyDisplay amount={o.codCollected ?? o.codAmount} currency={o.currency} className="font-semibold" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
