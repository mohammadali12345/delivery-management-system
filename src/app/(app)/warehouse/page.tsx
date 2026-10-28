import Link from "next/link";
import { ArrowRight, CircleHelp, Clock, ScanLine, Truck, Undo2, Warehouse } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listBatches } from "@/server/modules/batches/queries";
import { addDays, type SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/primitives";
import { PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { BatchTable } from "@/components/app/batch-table";

export const metadata = { title: "Warehouse" };

export default async function WarehousePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission("warehouse.view");
  const params = await searchParams;
  const now = new Date();
  const [inWarehouse, inbound, returnsHeld, missing, stale, byZone, receipts] = await Promise.all([
    db.order.count({ where: { custody: "AT_WAREHOUSE", status: "IN_WAREHOUSE" } }),
    db.order.count({ where: { custody: "WITH_PICKUP_AGENT" } }),
    db.order.count({ where: { custody: "AT_WAREHOUSE", status: "CANCELLED" } }),
    db.order.count({ where: { custody: "MISSING" } }),
    db.order.count({ where: { custody: "AT_WAREHOUSE", status: "IN_WAREHOUSE", receivedAt: { lt: addDays(now, -3) } } }),
    db.order.groupBy({ by: ["zoneId"], where: { custody: "AT_WAREHOUSE", status: "IN_WAREHOUSE" }, _count: true, orderBy: { _count: { zoneId: "desc" } } }),
    listBatches("WAREHOUSE_RECEIPT", { take: 12 }),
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
      <PreviewBanner phase={3}>Counts and receipts are live data. Recording warehouse receipts by scan (and the custody change it triggers) arrives in Phase 3.</PreviewBanner>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard index={0} label="Ready for dispatch" value={inWarehouse} icon={Warehouse} tone="primary" href="/warehouse/inventory" />
        <StatCard index={1} label="Inbound with pickup" value={inbound} icon={Truck} tone="info" hint="Collected, not yet received" />
        <StatCard index={2} label="Returns held" value={returnsHeld} icon={Undo2} tone="warning" href="/returns" />
        <StatCard index={3} label="Older than 3 days" value={stale} icon={Clock} tone={stale ? "warning" : "neutral"} href="/warehouse/inventory?age=3" />
        <StatCard index={4} label="Missing packages" value={missing} icon={CircleHelp} tone={missing ? "danger" : "neutral"} href="/orders?custody=MISSING" />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Ready for dispatch by area" />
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
            <Link href="/warehouse/inventory" className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-fg">Inventory <ArrowRight className="size-3.5 rtl-flip" /></Link>
          </div>
          <BatchTable rows={receipts} searchParams={params} showMerchant={false} />
        </div>
      </div>
    </PageBody>
  );
}
