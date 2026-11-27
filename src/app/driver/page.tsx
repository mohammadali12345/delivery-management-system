import { Banknote, CircleCheck, RotateCcw, Truck } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { driverToday } from "@/server/modules/drivers/app-queries";
import { formatDate } from "@/lib/utils";
import { MoneyStack } from "@/components/app/currency";
import { EmptyState } from "@/components/app/page";
import { CountUp } from "@/components/app/stat-card";
import { DriverOrderCard } from "./order-card";

export const metadata = { title: "Today" };

export default async function DriverHome() {
  const actor = await requirePermission("driver_app.access");
  const t = await driverToday(actor);
  const stats = [
    { label: "To deliver", value: t.active.length, Icon: Truck, cls: "text-primary bg-primary-soft" },
    { label: "Delivered today", value: t.deliveredToday, Icon: CircleCheck, cls: "text-success bg-success-soft" },
    { label: "Not delivered", value: t.failedToday, Icon: RotateCcw, cls: "text-warning bg-warning-soft" },
  ];
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Today</h1>
        <p className="text-[13px] text-muted">{formatDate(new Date())}</p>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        {stats.map(({ label, value, Icon, cls }) => (
          <div key={label} className="rounded-xl border border-border bg-surface p-3 shadow-xs">
            <span className={`grid size-7 place-items-center rounded-lg ${cls}`}><Icon className="size-4" /></span>
            <div className="mt-2 text-[22px] font-semibold leading-none"><CountUp value={value} /></div>
            <div className="mt-1 text-[11.5px] text-muted">{label}</div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-border bg-surface px-4 py-3.5 shadow-xs">
          <div className="text-[12px] text-muted">COD to collect</div>
          <MoneyStack totals={t.codExpected} className="mt-0.5 text-[18px] font-semibold" />
          <div className="mt-1 text-[11.5px] text-muted">{t.active.length} package{t.active.length === 1 ? "" : "s"} in hand · expected, not cash yet</div>
        </div>
        <div className="flex items-start justify-between rounded-xl bg-nav px-4 py-3.5 text-white">
          <div>
            <div className="text-[12px] text-nav-muted">Cash you are holding</div>
            <MoneyStack totals={t.codHeld} className="mt-0.5 text-[18px] font-semibold" />
            <div className="mt-1 text-[11.5px] text-nav-muted">Collected, not handed over</div>
          </div>
          <Banknote className="size-6 shrink-0 text-nav-muted" />
        </div>
      </div>
      <section>
        <h2 className="mb-2 text-[14px] font-semibold">Deliveries</h2>
        {t.active.length ? (
          <ul className="space-y-2.5">{t.active.map((o) => <DriverOrderCard key={o.id} o={o} />)}</ul>
        ) : (
          <div className="rounded-xl border border-border bg-surface"><EmptyState compact icon={Truck} title="No deliveries assigned right now" description="Packages appear here after the warehouse loads them onto your vehicle." /></div>
        )}
      </section>
    </div>
  );
}
