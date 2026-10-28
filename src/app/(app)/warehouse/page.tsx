import Link from "next/link";
import { ArrowRight, CircleHelp, Clock, PackageCheck, ScanLine, Truck, Undo2, Warehouse } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { incomingPickups, listBatches } from "@/server/modules/batches/queries";
import { AWAITING_DISPATCH, inventorySummary } from "@/server/modules/warehouse/inventory";
import { addDays, type SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/primitives";
import { PageBody, PageHeader } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { BatchCard, BatchTable } from "@/components/app/batch-table";

export const metadata = { title: "Warehouse" };

export default async function WarehousePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission("warehouse.view");
  const params = await searchParams;
  const now = new Date();
  const [summary, stale, byZone, receipts, openReceipts, incoming] = await Promise.all([
    inventorySummary(now),
    db.order.count({ where: { ...AWAITING_DISPATCH, receivedAt: { lt: addDays(now, -3) } } }),
    db.order.groupBy({ by: ["zoneId"], where: AWAITING_DISPATCH, _count: true, orderBy: { _count: { zoneId: "desc" } } }),
    listBatches("WAREHOUSE_RECEIPT", { take: 12, notStatus: "OPEN" }),
    listBatches("WAREHOUSE_RECEIPT", { status: "OPEN" }),
    incomingPickups(),
  ]);
  const zones = await db.zone.findMany({ where: { id: { in: byZone.map((z) => z.zoneId) } }, select: { id: true, name: true, region: true } });
  const max = byZone[0]?._count ?? 1;

  return (
    <PageBody>
      <PageHeader
        title="Warehouse"
        description="Physical custody inside the warehouse: received packages, returns held, and exceptions."
        actions={
          <>
            <Button asChild variant="secondary"><Link href="/warehouse/inventory">Inventory</Link></Button>
            <Button asChild><Link href="/warehouse/receive"><ScanLine /> Receive packages</Link></Button>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard index={0} label="In warehouse" value={summary.inWarehouse} icon={Warehouse} tone="primary" href="/warehouse/inventory" hint="Verified by receipt scan" />
        <StatCard index={1} label="Awaiting dispatch" value={summary.awaiting} icon={PackageCheck} tone="success" href="/warehouse/inventory?view=awaiting" />
        <StatCard index={2} label="Inbound with pickup" value={summary.inbound} icon={Truck} tone="info" href="/warehouse/receive" hint={`${incoming.length} batch(es) to receive`} />
        <StatCard index={3} label="Returns held" value={summary.returnsHeld} icon={Undo2} tone="warning" href="/warehouse/inventory?view=returns" />
        <StatCard index={4} label="Older than 3 days" value={stale} icon={Clock} tone={stale ? "warning" : "neutral"} href="/warehouse/inventory?view=awaiting&age=3" />
        <StatCard index={5} label="Missing packages" value={summary.missing} icon={CircleHelp} tone={summary.missing ? "danger" : "neutral"} href="/warehouse/inventory?view=missing" />
      </div>
      {openReceipts.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-2 text-[14px] font-semibold">Receipts in progress</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {openReceipts.map((b) => (
              <BatchCard key={b.id} batch={b} href={`/warehouse/receive/${b.id}`} subtitle={`Receiving · ${b.assignee?.name ?? ""}`} />
            ))}
          </div>
        </section>
      )}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 [&>*]:min-w-0">
        <Card>
          <CardHeader title="Awaiting dispatch by area" />
          {byZone.length ? (
            <ul className="divide-y divide-border">
              {byZone.map((z) => {
                const zone = zones.find((x) => x.id === z.zoneId);
                return (
                  <li key={z.zoneId} className="px-4 py-2.5">
                    <div className="flex justify-between text-[13px]">
                      <span><span className="font-medium">{zone?.name}</span> <span className="text-[12px] text-muted">· {zone?.region}</span></span>
                      <span className="tabular font-medium">{z._count}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <div className="h-full rounded-full bg-primary/80" style={{ width: `${(z._count / max) * 100}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-4 py-8 text-center text-[13px] text-subtle">Nothing waiting for dispatch.</p>
          )}
        </Card>
        <div className="xl:col-span-2">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Recent warehouse receipts</h2>
            <Link href="/warehouse/inventory?view=history" className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-fg">Receiving history <ArrowRight className="size-3.5 rtl-flip" /></Link>
          </div>
          <BatchTable rows={receipts} hrefBase="/warehouse/receive" searchParams={params} showMerchant={false} />
        </div>
      </div>
    </PageBody>
  );
}
