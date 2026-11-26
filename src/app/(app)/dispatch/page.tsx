import { ClipboardList, PackageCheck, Truck, Users } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listBatches } from "@/server/modules/batches/queries";
import { listDrivers } from "@/server/modules/drivers/queries";
import { listOrders, type OrderRow } from "@/server/modules/orders/queries";
import { formatDate, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { Card, CardHeader } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { DataTable, type Column } from "@/components/app/data-table";
import { BatchCard, BatchTable } from "@/components/app/batch-table";
import { BulkBar, ClearFilters, FilterSelect, SearchInput, SelectionProvider } from "@/components/app/table-client";
import { CurrencyDisplay } from "@/components/app/currency";
import { AssignBar, UnassignButton } from "./assign-bar";

export const metadata = { title: "Dispatch" };

const base: Column<OrderRow>[] = [
  { key: "tracking", header: "Order", mobile: "title", cell: (o) => <span className="font-mono text-[12.5px] font-medium">{o.trackingCode}</span> },
  { key: "customer", header: "Recipient", mobile: "subtitle", cell: (o) => <span className="font-medium">{o.customerName}</span> },
  { key: "zone", header: "Area", mobile: "meta", cell: (o) => o.zone.name },
  { key: "merchant", header: "Merchant", mobile: "meta", cell: (o) => o.merchant.name },
  { key: "cod", header: "COD", align: "end", mobile: "meta", cell: (o) => <CurrencyDisplay amount={o.codAmount} currency={o.currency} className="font-medium" /> },
];
const readyColumns: Column<OrderRow>[] = [
  ...base,
  { key: "received", header: "In warehouse since", cell: (o) => <span className="text-muted">{o.receivedAt ? formatDate(o.receivedAt) : "—"}</span> },
];
const assignedColumns: Column<OrderRow>[] = [
  ...base,
  { key: "driver", header: "Driver", mobile: "meta", cell: (o) => <span className="font-medium">{o.assignedBatch?.assignee?.name ?? "—"}</span> },
  { key: "run", header: "Run", cell: (o) => <span className="font-mono text-[12px] text-muted">{o.assignedBatch?.code}</span> },
];

type View = "ready" | "assigned" | "runs";

export default async function DispatchPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("dispatch.view");
  const canManage = hasPermission(actor.role, "dispatch.manage");
  const params = await searchParams;
  const view: View = sp(params, "view") === "assigned" ? "assigned" : sp(params, "view") === "runs" ? "runs" : "ready";
  const page = parsePage(sp(params, "page"));
  const driverFilter = sp(params, "driver");

  const ready: Prisma.OrderWhereInput = { custody: "AT_WAREHOUSE", status: "IN_WAREHOUSE", assignedBatchId: null };
  const assigned: Prisma.OrderWhereInput = { custody: "AT_WAREHOUSE", assignedBatchId: { not: null }, ...(driverFilter ? { assignedBatch: { assigneeId: driverFilter } } : {}) };

  const [list, readyCount, assignedCount, withDrivers, drivers, zones, merchants, openRuns, history] = await Promise.all([
    view === "runs"
      ? Promise.resolve({ rows: [], total: 0 })
      : listOrders(actor, { zoneId: sp(params, "zone"), merchantId: sp(params, "merchant"), q: sp(params, "q"), page, pageSize: 25, sort: "created:asc", extraWhere: view === "ready" ? ready : assigned }),
    db.order.count({ where: ready }),
    db.order.count({ where: { custody: "AT_WAREHOUSE", assignedBatchId: { not: null } } }),
    db.order.count({ where: { custody: "WITH_DRIVER" } }),
    listDrivers(actor),
    db.zone.findMany({ orderBy: [{ sortOrder: "asc" }], select: { id: true, name: true } }),
    db.merchant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listBatches("DISPATCH", { status: "OPEN", take: 50 }),
    view === "runs" ? listBatches("DISPATCH", { notStatus: "OPEN", take: 100 }) : Promise.resolve([]),
  ]);
  const active = drivers.filter((d) => d.isActive);
  const assignedByDriver = new Map(openRuns.map((r) => [r.assigneeId, r.pending]));

  const tabs = (["ready", "assigned", "runs"] as const).map((v) => ({
    href: v === "ready" ? "/dispatch" : `/dispatch?view=${v}`,
    label: v === "ready" ? "Ready to assign" : v === "assigned" ? "Assigned, not loaded" : "Run history",
    active: view === v,
    count: v === "ready" ? readyCount : v === "assigned" ? assignedCount : undefined,
  }));

  return (
    <PageBody>
      <PageHeader title="Dispatch" description="Assign verified warehouse packages to drivers, then confirm each package with a loading scan. Assigning alone moves nothing." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard index={0} label="Ready to assign" value={readyCount} icon={PackageCheck} tone="primary" hint="Verified in warehouse" />
        <StatCard index={1} label="Assigned, not loaded" value={assignedCount} icon={ClipboardList} tone="warning" />
        <StatCard index={2} label="Out with drivers" value={withDrivers} icon={Truck} tone="info" />
        <StatCard index={3} label="Active drivers" value={active.length} icon={Users} tone="neutral" />
      </div>

      {openRuns.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-2 text-[14px] font-semibold">Open runs — loading in progress</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {openRuns.map((r) => (
              <BatchCard key={r.id} batch={r} href={`/dispatch/${r.id}`} title={r.assignee?.name ?? "Driver"} subtitle={`${r.expected} assigned`} />
            ))}
          </div>
        </section>
      )}

      <LinkTabs items={tabs} id="dispatch-tabs" />
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px] [&>*]:min-w-0">
        <div>
          {view === "runs" ? (
            <BatchTable rows={history} hrefBase="/dispatch" searchParams={params} showMerchant={false} assigneeHeader="Driver" />
          ) : (
            <>
              <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
                <SearchInput placeholder="Search orders…" />
                <div className="flex flex-wrap gap-2">
                  <FilterSelect param="zone" label="Area" options={zones.map((z) => ({ value: z.id, label: z.name }))} />
                  <FilterSelect param="merchant" label="Merchant" options={merchants.map((m) => ({ value: m.id, label: m.name }))} />
                  {view === "assigned" && <FilterSelect param="driver" label="Driver" options={active.map((d) => ({ value: d.id, label: d.name }))} />}
                  <ClearFilters params={["q", "zone", "merchant", "driver"]} />
                </div>
              </div>
              <SelectionProvider>
                <DataTable
                  rows={list.rows}
                  columns={view === "ready" ? readyColumns : assignedColumns}
                  rowKey={(o) => o.id}
                  rowHref={(o) => `/orders/${o.id}`}
                  basePath="/dispatch"
                  searchParams={params}
                  total={list.total}
                  page={page}
                  pageSize={25}
                  selectable={canManage}
                  empty={
                    <EmptyState
                      icon={PackageCheck}
                      title={view === "ready" ? "Nothing waiting for a driver" : "No packages waiting to be loaded"}
                      description={view === "ready" ? "Packages appear here after warehouse verification." : undefined}
                    />
                  }
                />
                {canManage && (
                  <BulkBar>
                    <AssignBar drivers={active.map((d) => ({ id: d.id, name: d.name, load: d.activeLoad + (assignedByDriver.get(d.id) ?? 0) }))} />
                    {view === "assigned" && <UnassignButton />}
                  </BulkBar>
                )}
              </SelectionProvider>
            </>
          )}
        </div>
        <Card className="h-fit overflow-hidden">
          <CardHeader title="Driver workload" description="Assigned (not loaded) · out for delivery" />
          <ul className="divide-y divide-border">
            {active.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{d.name}</span>
                  <span className="block truncate text-[12px] text-muted">{d.driverProfile?.homeZone?.name ?? "—"}</span>
                </span>
                <span className="flex shrink-0 gap-1.5">
                  <span className="tabular rounded-md bg-warning-soft px-2 py-0.5 text-[12px] font-medium text-warning-fg" title="Assigned, not loaded">{assignedByDriver.get(d.id) ?? 0}</span>
                  <span className="tabular rounded-md bg-surface-3 px-2 py-0.5 text-[12px] font-medium" title="With the driver">{d.activeLoad}</span>
                </span>
              </li>
            ))}
            {active.length === 0 && <li className="px-4 py-6 text-center text-[12.5px] text-subtle">No active drivers.</li>}
          </ul>
        </Card>
      </div>
    </PageBody>
  );
}
