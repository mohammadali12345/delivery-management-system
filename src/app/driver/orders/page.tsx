import { Package } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { driverRecent, driverToday } from "@/server/modules/drivers/app-queries";
import { EmptyState } from "@/components/app/page";
import { DriverOrderCard } from "../order-card";

export const metadata = { title: "Orders" };

export default async function DriverOrders() {
  const actor = await requirePermission("driver_app.access");
  const [t, recent] = await Promise.all([driverToday(actor), driverRecent(actor)]);
  return (
    <div className="space-y-5">
      <h1 className="text-[20px] font-semibold tracking-[-0.02em]">My orders</h1>
      <section>
        <h2 className="mb-2 text-[13px] font-semibold text-muted">With me now · {t.active.length}</h2>
        {t.active.length ? <ul className="space-y-2.5">{t.active.map((o) => <DriverOrderCard key={o.id} o={o} />)}</ul> : <p className="rounded-xl border border-dashed border-border-strong px-4 py-5 text-center text-[13px] text-subtle">Nothing loaded right now.</p>}
      </section>
      <section>
        <h2 className="mb-2 text-[13px] font-semibold text-muted">Recently completed</h2>
        {recent.length ? <ul className="space-y-2.5">{recent.map((o) => <DriverOrderCard key={o.id} o={o} />)}</ul> : <div className="rounded-xl border border-border bg-surface"><EmptyState compact icon={Package} title="No completed deliveries yet" /></div>}
      </section>
    </div>
  );
}
