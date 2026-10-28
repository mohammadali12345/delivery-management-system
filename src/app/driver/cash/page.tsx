import { Banknote } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { driverToday } from "@/server/modules/drivers/app-queries";
import { CurrencyDisplay } from "@/components/app/currency";
import { EmptyState } from "@/components/app/page";

export const metadata = { title: "Cash" };

export default async function DriverCash() {
  const actor = await requirePermission("driver_app.access");
  const { codHeld } = await driverToday(actor);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Cash</h1>
        <p className="text-[13px] text-muted">COD you collected that has not been reconciled with accounting.</p>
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
      <div className="rounded-xl border border-dashed border-border-strong px-4 py-3 text-[12.5px] text-muted">Settlement history and shift summaries arrive with driver settlements in Phase 5.</div>
    </div>
  );
}
