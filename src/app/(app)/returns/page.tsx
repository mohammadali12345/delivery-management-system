import Link from "next/link";
import { ScanLine, Store, Truck, Undo2, Warehouse } from "lucide-react";
import type { ReturnStage } from "@/generated/prisma/enums";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listOrders } from "@/server/modules/orders/queries";
import { sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { Button } from "@/components/ui/button";
import { EmptyState, PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { OrderTable } from "@/components/app/order-table";
import { FilterSelect } from "@/components/app/table-client";
import { RETURN_STAGE } from "@/components/app/status";

export const metadata = { title: "Returns" };

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("returns.view");
  const params = await searchParams;
  const page = parsePage(sp(params, "page"));
  const stage = sp(params, "stage") as ReturnStage | undefined;
  const open: ReturnStage[] = ["RETURN_PENDING", "RETURNING_TO_WAREHOUSE", "RECEIVED_AT_WAREHOUSE", "READY_FOR_MERCHANT"];

  const [byStage, withDriver, { rows, total }] = await Promise.all([
    db.order.groupBy({ by: ["returnStage"], where: { status: "CANCELLED" }, _count: true }),
    db.order.count({ where: { status: "CANCELLED", custody: "WITH_DRIVER" } }),
    listOrders(actor, { page, pageSize: 20, extraWhere: { status: "CANCELLED", returnStage: stage ? stage : { in: open } } }),
  ]);
  const c = (s: ReturnStage[]) => byStage.filter((r) => s.includes(r.returnStage)).reduce((a, r) => a + r._count, 0);

  return (
    <PageBody>
      <PageHeader
        title="Returns"
        description="Cancelled orders tracked separately from their physical return. A cancellation is not a return until the package is scanned back."
        actions={<Button asChild><Link href="/returns/scan"><ScanLine /> Return scanner</Link></Button>}
      />
      <PreviewBanner phase={5}>Return stages are live data. Return batches, return-receipt scans and merchant handover scans are built in Phases 3–5; financial adjustments wait for the return-fee policy (open question #1).</PreviewBanner>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard index={0} label="Still with drivers" value={withDriver} icon={Truck} tone={withDriver ? "danger" : "neutral"} hint="Cancelled, not yet scanned back" />
        <StatCard index={1} label="Held at warehouse" value={c(["RECEIVED_AT_WAREHOUSE"])} icon={Warehouse} tone="primary" />
        <StatCard index={2} label="Ready for merchant" value={c(["READY_FOR_MERCHANT"])} icon={Undo2} tone="warning" />
        <StatCard index={3} label="Returned to merchants" value={c(["RETURNED_TO_MERCHANT", "CLOSED"])} icon={Store} tone="success" />
      </div>
      <div className="mb-3 flex gap-2">
        <FilterSelect param="stage" label="Stage" allLabel="All open" options={Object.entries(RETURN_STAGE).filter(([k]) => k !== "NONE").map(([v, m]) => ({ value: v, label: m.label }))} />
      </div>
      <OrderTable rows={rows} total={total} page={page} pageSize={20} basePath="/returns" searchParams={params} columns={["tracking", "customer", "merchant", "cod", "returnStage", "custody", "driver"]} empty={<EmptyState icon={Undo2} title="No returns in this stage" />} />
    </PageBody>
  );
}
