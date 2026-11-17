import Link from "next/link";
import { PackageSearch } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { listOrders, type OrderRow } from "@/server/modules/orders/queries";
import { formatDate, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { EmptyState, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { ClearFilters, DateInputsFilter, FilterSelect, SearchInput } from "@/components/app/table-client";
import { addDays, parseBusinessDate } from "@/lib/utils";
import { CurrencyDisplay } from "@/components/app/currency";
import { ORDER_STATUS, OrderStatusBadge } from "@/components/app/status";

export const metadata = { title: "My orders" };

const columns: Column<OrderRow>[] = [
  { key: "tracking", header: "Order", mobile: "title", cell: (o) => <div><Link href={`/portal/orders/${o.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{o.trackingCode}</Link><div className="font-mono text-[11.5px] text-subtle">{o.barcode}</div></div> },
  { key: "customer", header: "Recipient", mobile: "subtitle", cell: (o) => <div><div className="font-medium">{o.customerName}</div><div className="text-[12px] text-muted">{o.zone.name}</div></div> },
  { key: "cod", header: "COD", align: "end", mobile: "meta", cell: (o) => <CurrencyDisplay amount={o.codAmount} currency={o.currency} /> },
  { key: "status", header: "Status", mobile: "badge", cell: (o) => <OrderStatusBadge status={o.status} /> },
  { key: "created", header: "Created", mobile: "meta", cell: (o) => <span className="text-muted">{formatDate(o.createdAt)}</span> },
];

export default async function PortalOrders({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("portal.access");
  const params = await searchParams;
  const page = parsePage(sp(params, "page"));
  // listOrders applies orderScope: a merchant only ever sees their own orders.
  const from = parseBusinessDate(sp(params, "from"));
  const toDay = parseBusinessDate(sp(params, "to"));
  const to = toDay ? addDays(toDay, 1) : undefined;
  const { rows, total } = await listOrders(actor, { q: sp(params, "q"), status: sp(params, "status"), page, pageSize: 20, extraWhere: from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } } : undefined });
  return (
    <>
      <PageHeader title="My orders" description="Search by tracking code, barcode, recipient or phone." />
      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <SearchInput placeholder="Search my orders…" />
        <div className="flex flex-wrap gap-2">
          <FilterSelect param="status" label="Status" options={Object.entries(ORDER_STATUS).map(([v, m]) => ({ value: v, label: m.label }))} />
          <DateInputsFilter />
          <ClearFilters params={["q", "status", "from", "to"]} />
        </div>
      </div>
      <DataTable rows={rows} columns={columns} rowKey={(o) => o.id} rowHref={(o) => `/portal/orders/${o.id}`} basePath="/portal/orders" searchParams={params} total={total} page={page} pageSize={20} empty={<EmptyState icon={PackageSearch} title="No orders found" />} />
    </>
  );
}
