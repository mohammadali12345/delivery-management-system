import Link from "next/link";
import { Package, Warehouse } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { DRIVER_APP_FILTERS, driverOrders, type DriverAppFilter } from "@/server/modules/drivers/app-queries";
import { cn, sp, type SearchParams } from "@/lib/utils";
import { EmptyState } from "@/components/app/page";
import { LiveRefresh } from "@/components/app/live-refresh";
import { DriverOrderCard } from "../order-card";

export const metadata = { title: "Orders" };

const LABEL: Record<DriverAppFilter, string> = { todo: "To deliver", done: "Completed", failed: "Cancelled / failed", all: "All orders" };
const EMPTY: Record<DriverAppFilter, string> = {
  todo: "Nothing to deliver right now",
  done: "No completed deliveries yet",
  failed: "No cancelled or failed orders",
  all: "No orders yet",
};

export default async function DriverOrders({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("driver_app.access");
  const raw = sp(await searchParams, "f");
  const filter: DriverAppFilter = (DRIVER_APP_FILTERS as readonly string[]).includes(raw ?? "") ? (raw as DriverAppFilter) : "todo";
  const { rows, counts, waitingAtWarehouse } = await driverOrders(actor, filter);
  return (
    <div className="space-y-4">
      <LiveRefresh />
      <h1 className="text-[20px] font-semibold tracking-[-0.02em]">My orders</h1>
      <nav className="scrollbar-thin -mx-4 flex gap-2 overflow-x-auto px-4" aria-label="Filter orders">
        {DRIVER_APP_FILTERS.map((f) => (
          <Link
            key={f}
            href={f === "todo" ? "/driver/orders" : `/driver/orders?f=${f}`}
            scroll={false}
            aria-current={f === filter ? "page" : undefined}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-colors",
              f === filter ? "border-transparent bg-fg text-bg" : "border-border bg-surface text-muted active:bg-surface-2",
            )}
          >
            {LABEL[f]}
            <span className={cn("tabular text-[12px]", f === filter ? "opacity-70" : "text-subtle")}>{counts[f]}</span>
          </Link>
        ))}
      </nav>
      {filter === "todo" && waitingAtWarehouse > 0 && (
        <p className="flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3.5 py-2.5 text-[12.5px] text-muted">
          <Warehouse className="size-4 shrink-0" />
          {waitingAtWarehouse} more assigned to you, waiting for the loading scan at the warehouse
        </p>
      )}
      {rows.length ? (
        <ul className="space-y-2.5">{rows.map((o) => <DriverOrderCard key={o.id} o={o} />)}</ul>
      ) : (
        <div className="rounded-xl border border-border bg-surface"><EmptyState compact icon={Package} title={EMPTY[filter]} /></div>
      )}
      {rows.length === 100 && <p className="text-center text-[12px] text-subtle">Showing the latest 100</p>}
    </div>
  );
}
