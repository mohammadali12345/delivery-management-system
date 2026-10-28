import { Warehouse } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listOrders } from "@/server/modules/orders/queries";
import { addDays, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { OrderTable } from "@/components/app/order-table";
import { FilterSelect, SearchInput, ClearFilters } from "@/components/app/table-client";

export const metadata = { title: "Warehouse inventory" };

export default async function InventoryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("warehouse.view");
  const params = await searchParams;
  const page = parsePage(sp(params, "page"));
  const age = Number(sp(params, "age") ?? 0);
  const [{ rows, total }, merchants, zones] = await Promise.all([
    listOrders(actor, {
      q: sp(params, "q"),
      merchantId: sp(params, "merchant"),
      zoneId: sp(params, "zone"),
      sort: sp(params, "sort"),
      page,
      pageSize: 25,
      extraWhere: { custody: "AT_WAREHOUSE", ...(age > 0 ? { receivedAt: { lt: addDays(new Date(), -age) } } : {}) },
    }),
    db.merchant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.zone.findMany({ orderBy: [{ sortOrder: "asc" }], select: { id: true, name: true } }),
  ]);
  return (
    <PageBody>
      <PageHeader title="Warehouse inventory" description="Every package physically in the warehouse right now — awaiting dispatch or held as a return." />
      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
        <SearchInput placeholder="Search inventory…" />
        <div className="flex flex-wrap gap-2">
          <FilterSelect param="merchant" label="Merchant" options={merchants.map((m) => ({ value: m.id, label: m.name }))} />
          <FilterSelect param="zone" label="Area" options={zones.map((z) => ({ value: z.id, label: z.name }))} />
          <FilterSelect param="age" label="Age" allLabel="Any" options={[{ value: "1", label: "> 1 day" }, { value: "3", label: "> 3 days" }, { value: "7", label: "> 7 days" }]} />
          <ClearFilters params={["q", "merchant", "zone", "age"]} />
        </div>
      </div>
      <OrderTable
        rows={rows}
        total={total}
        page={page}
        pageSize={25}
        basePath="/warehouse/inventory"
        searchParams={params}
        columns={["tracking", "customer", "merchant", "cod", "status", "returnStage", "created"]}
        empty={<EmptyState icon={Warehouse} title="Nothing in the warehouse" description="Packages appear here once received at the warehouse." />}
      />
    </PageBody>
  );
}
