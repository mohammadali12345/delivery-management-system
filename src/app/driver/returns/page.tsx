import { Undo2 } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { driverToday } from "@/server/modules/drivers/app-queries";
import { EmptyState } from "@/components/app/page";
import { DriverOrderCard } from "../order-card";

export const metadata = { title: "Returns" };

export default async function DriverReturns() {
  const actor = await requirePermission("driver_app.access");
  const { returnsHeld } = await driverToday(actor);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Returns I hold</h1>
        <p className="text-[13px] text-muted">Cancelled packages must be scanned back at the warehouse at your next check-in.</p>
      </div>
      {returnsHeld.length ? <ul className="space-y-2.5">{returnsHeld.map((o) => <DriverOrderCard key={o.id} o={o} />)}</ul> : <div className="rounded-xl border border-border bg-surface"><EmptyState compact icon={Undo2} title="No returns to bring back" /></div>}
    </div>
  );
}
