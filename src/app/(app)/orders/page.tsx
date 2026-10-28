import Link from "next/link";
import { FileUp, PackageSearch, Plus } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listOrders, type OrderRow } from "@/server/modules/orders/queries";
import { formatDate, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/overlays";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { ClearFilters, ColumnToggle, FilterSelect, SearchInput, SelectionProvider, BulkBar } from "@/components/app/table-client";
import { CurrencyDisplay } from "@/components/app/currency";
import { CUSTODY, CustodyBadge, ORDER_STATUS, OrderStatusBadge } from "@/components/app/status";

export const metadata = { title: "Orders" };
const PAGE_SIZE = 25;

const columns: Column<OrderRow>[] = [
  {
    key: "tracking",
    header: "Order",
    sortKey: "tracking",
    mobile: "title",
    cell: (o) => (
      <div className="min-w-0">
        <Link href={`/orders/${o.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{o.trackingCode}</Link>
        <div className="font-mono text-[11.5px] text-subtle">{o.barcode}</div>
      </div>
    ),
  },
  {
    key: "customer",
    header: "Recipient",
    sortKey: "customer",
    mobile: "subtitle",
    cell: (o) => (
      <div className="min-w-0 max-w-[220px]">
        <div className="truncate font-medium">{o.customerName}</div>
        <div className="truncate text-[12px] text-muted">{o.zone.name}{o.city ? ` · ${o.city}` : ""}</div>
      </div>
    ),
  },
  { key: "merchant", header: "Merchant", hideable: true, mobile: "meta", cell: (o) => <span className="whitespace-nowrap">{o.merchant.name}</span> },
  { key: "cod", header: "COD", sortKey: "cod", align: "end", mobile: "meta", cell: (o) => <CurrencyDisplay amount={o.codAmount} currency={o.currency} className="font-medium" /> },
  { key: "fee", header: "Fee", align: "end", hideable: true, mobile: "hidden", cell: (o) => <CurrencyDisplay amount={o.deliveryFee} currency={o.currency} muted /> },
  { key: "status", header: "Status", sortKey: "status", mobile: "badge", cell: (o) => <OrderStatusBadge status={o.status} /> },
  { key: "custody", header: "Custody", hideable: true, mobile: "hidden", cell: (o) => <CustodyBadge custody={o.custody} /> },
  { key: "driver", header: "Driver", hideable: true, mobile: "hidden", cell: (o) => o.driver?.name ?? <span className="text-subtle">—</span> },
  { key: "created", header: "Created", sortKey: "created", hideable: true, mobile: "meta", cell: (o) => <span className="whitespace-nowrap text-muted">{formatDate(o.createdAt)}</span> },
];

export default async function OrdersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("orders.view.all");
  const params = await searchParams;
  const page = parsePage(sp(params, "page"));

  const [{ rows, total }, merchants, zones] = await Promise.all([
    listOrders(actor, {
      q: sp(params, "q"),
      status: sp(params, "status"),
      merchantId: sp(params, "merchant"),
      zoneId: sp(params, "zone"),
      currency: sp(params, "currency"),
      custody: sp(params, "custody"),
      sort: sp(params, "sort"),
      page,
      pageSize: PAGE_SIZE,
    }),
    db.merchant.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.zone.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const filtered = ["q", "status", "merchant", "zone", "currency", "custody"].some((k) => sp(params, k));

  return (
    <PageBody>
      <PageHeader
        title="Orders"
        description="Every registered package across all merchants. Search by tracking code, barcode, recipient or phone."
        actions={
          <>
            <Tip content="Bulk CSV / Excel import arrives in Phase 2">
              <span>
                <Button variant="secondary" disabled>
                  <FileUp /> Import
                </Button>
              </span>
            </Tip>
            {hasPermission(actor.role, "orders.create") && (
              <Button asChild>
                <Link href="/orders/new">
                  <Plus /> New order
                </Link>
              </Button>
            )}
          </>
        }
      />

      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
        <SearchInput placeholder="Search orders…" />
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect param="status" label="Status" options={Object.entries(ORDER_STATUS).map(([v, m]) => ({ value: v, label: m.label }))} />
          <FilterSelect param="merchant" label="Merchant" options={merchants.map((m) => ({ value: m.id, label: m.name }))} />
          <FilterSelect param="zone" label="Area" options={zones.map((z) => ({ value: z.id, label: z.name }))} />
          <FilterSelect param="custody" label="Custody" options={Object.entries(CUSTODY).map(([v, m]) => ({ value: v, label: m.label }))} />
          <FilterSelect param="currency" label="Currency" options={[{ value: "USD", label: "USD" }, { value: "LBP", label: "LBP" }]} />
          <ClearFilters params={["q", "status", "merchant", "zone", "currency", "custody"]} />
        </div>
        <div className="lg:ms-auto">
          <ColumnToggle columns={columns.filter((c) => c.hideable).map((c) => ({ key: c.key, label: String(c.header) }))} />
        </div>
      </div>

      <SelectionProvider>
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(o) => o.id}
          rowHref={(o) => `/orders/${o.id}`}
          basePath="/orders"
          searchParams={params}
          total={total}
          page={page}
          pageSize={PAGE_SIZE}
          selectable
          empty={
            filtered ? (
              <EmptyState icon={PackageSearch} title="No orders match these filters" description="Try a different search term or clear the filters." />
            ) : (
              <EmptyState
                icon={PackageSearch}
                title="No orders yet"
                description="Register the first order from a merchant invoice."
                action={
                  hasPermission(actor.role, "orders.create") && (
                    <Button asChild>
                      <Link href="/orders/new"><Plus /> New order</Link>
                    </Button>
                  )
                }
              />
            )
          }
        />
        <BulkBar>
          <span className="text-[12.5px] text-white/60">Bulk dispatch & export arrive in Phases 4 and 7</span>
        </BulkBar>
      </SelectionProvider>
    </PageBody>
  );
}
