import { PackageCheck, Truck, Users } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listDrivers } from "@/server/modules/drivers/queries";
import { listOrders, type OrderRow } from "@/server/modules/orders/queries";
import { formatDate, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { Card, CardHeader } from "@/components/ui/primitives";
import { EmptyState, PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { DataTable, type Column } from "@/components/app/data-table";
import { BulkBar, ClearFilters, FilterSelect, SearchInput, SelectionProvider } from "@/components/app/table-client";
import { CurrencyDisplay } from "@/components/app/currency";
import { AssignBar } from "./assign-bar";

export const metadata = { title: "Dispatch" };

const columns: Column<OrderRow>[] = [
  { key: "tracking", header: "Order", mobile: "title", cell: (o) => <span className="font-mono text-[12.5px] font-medium">{o.trackingCode}</span> },
  { key: "customer", header: "Recipient", mobile: "subtitle", cell: (o) => <span className="font-medium">{o.customerName}</span> },
  { key: "zone", header: "Area", mobile: "meta", cell: (o) => o.zone.name },
  { key: "merchant", header: "Merchant", mobile: "meta", cell: (o) => o.merchant.name },
  { key: "cod", header: "COD", align: "end", mobile: "meta", cell: (o) => <CurrencyDisplay amount={o.codAmount} currency={o.currency} className="font-medium" /> },
  { key: "created", header: "Registered", cell: (o) => <span className="text-muted">{formatDate(o.createdAt)}</span> },
];

export default async function DispatchPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("dispatch.view");
  const params = await searchParams;
  const page = parsePage(sp(params, "page"));
  const [{ rows, total }, drivers, zones, merchants] = await Promise.all([
    listOrders(actor, { zoneId: sp(params, "zone"), merchantId: sp(params, "merchant"), q: sp(params, "q"), page, pageSize: 25, extraWhere: { custody: "AT_WAREHOUSE", status: "IN_WAREHOUSE" } }),
    listDrivers(),
    db.zone.findMany({ orderBy: [{ sortOrder: "asc" }], select: { id: true, name: true } }),
    db.merchant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const active = drivers.filter((d) => d.isActive);

  return (
    <PageBody>
      <PageHeader title="Dispatch" description="Assign verified warehouse packages to drivers, then confirm each package with a loading scan." />
      <PreviewBanner phase={4}>
        You can filter and select real ready-to-dispatch orders. Creating dispatch batches, loading scans and printed manifests arrive in Phase 4 — an order only becomes &ldquo;Out for delivery&rdquo; after its loading scan.
      </PreviewBanner>
      <div className="mb-4 grid grid-cols-3 gap-3">
        <StatCard index={0} label="Ready to dispatch" value={total} icon={PackageCheck} tone="primary" />
        <StatCard index={1} label="Active drivers" value={active.length} icon={Users} tone="info" />
        <StatCard index={2} label="Packages with drivers" value={active.reduce((a, d) => a + d.activeLoad, 0)} icon={Truck} tone="warning" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div>
          <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
            <SearchInput placeholder="Search ready orders…" />
            <div className="flex flex-wrap gap-2">
              <FilterSelect param="zone" label="Area" options={zones.map((z) => ({ value: z.id, label: z.name }))} />
              <FilterSelect param="merchant" label="Merchant" options={merchants.map((m) => ({ value: m.id, label: m.name }))} />
              <ClearFilters params={["q", "zone", "merchant"]} />
            </div>
          </div>
          <SelectionProvider>
            <DataTable rows={rows} columns={columns} rowKey={(o) => o.id} basePath="/dispatch" searchParams={params} total={total} page={page} pageSize={25} selectable empty={<EmptyState icon={PackageCheck} title="Nothing ready to dispatch" description="Orders appear here after warehouse verification." />} />
            <BulkBar>
              <AssignBar drivers={active.map((d) => ({ id: d.id, name: d.name }))} />
            </BulkBar>
          </SelectionProvider>
        </div>
        <Card className="h-fit overflow-hidden">
          <CardHeader title="Drivers" description="Current load" />
          <ul className="divide-y divide-border">
            {active.map((d) => (
              <li key={d.id} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                <span>
                  <span className="font-medium">{d.name}</span>
                  <span className="block text-[12px] text-muted">{d.driverProfile?.homeZone?.name ?? "—"}</span>
                </span>
                <span className="tabular rounded-md bg-surface-3 px-2 py-0.5 text-[12px] font-medium">{d.activeLoad}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </PageBody>
  );
}
