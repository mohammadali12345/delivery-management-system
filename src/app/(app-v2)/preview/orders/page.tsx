import Link from "next/link";
import { CircleAlert, FileUp, Hand, PackageSearch, Plus } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { hasPermission } from "@/domain/permissions";
import { tryNormalizePhone } from "@/domain/phone";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listOrders, type OrderRow } from "@/server/modules/orders/queries";
import { formatDate, formatRelative, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { ClearFilters, ColumnToggle, FilterSelect, SearchInput, SelectionProvider, BulkBar } from "@/components/app/table-client";
import { OrderBulkActions } from "@/app/(app)/orders/bulk-actions";
import { Money, Page, PageTitle } from "@/components/v2/ui";
import { LinkTabs, Reveal } from "@/components/v2/motion";
import { PersonChip, StageTrack } from "@/components/v2/shipment";
import { fmtMoney } from "@/components/v2/format";

export const metadata = { title: "Shipments (preview)" };
const PAGE_SIZE = 25;

/** Saved views: each package belongs to the view of where it physically is. */
const VIEWS: { key: string; label: string; where: Prisma.OrderWhereInput; alert?: boolean }[] = [
  { key: "all", label: "All", where: {} },
  { key: "pending", label: "Pending pickup", where: { status: { in: ["REGISTERED", "PENDING_VALIDATION"] } } },
  { key: "transit", label: "In transit", where: { custody: "WITH_PICKUP_AGENT" } },
  { key: "warehouse", label: "In warehouse", where: { custody: "AT_WAREHOUSE", status: { not: "CANCELLED" } } },
  { key: "out", label: "Out for delivery", where: { custody: "WITH_DRIVER", status: { not: "CANCELLED" } } },
  { key: "delivered", label: "Delivered", where: { status: "DELIVERED" } },
  { key: "returns", label: "Returns", where: { status: "CANCELLED" } },
  { key: "exceptions", label: "Needs attention", alert: true, where: { OR: [{ custody: { in: ["MISSING", "LOST"] } }, { codDiscrepancy: true }, { cancelRequestedAt: { not: null } }] } },
];

const detail = (o: { id: string }) => `/preview/orders/${o.id}`;

const columns: Column<OrderRow>[] = [
  {
    key: "tracking",
    header: "Shipment",
    sortKey: "tracking",
    mobile: "title",
    cell: (o) => (
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <Link href={detail(o)} className="wb-code text-body font-medium hover:text-primary">{o.trackingCode}</Link>
          {o.codDiscrepancy && <CircleAlert className="size-3.5 text-danger" aria-label="COD collected differs" />}
          {o.cancelRequestedAt && <Hand className="size-3.5 text-warning" aria-label="Cancellation requested" />}
        </div>
        <div className="wb-code mt-0.5 text-cap text-subtle">{o.barcode}</div>
      </div>
    ),
  },
  {
    key: "customer",
    header: "Recipient",
    sortKey: "customer",
    mobile: "subtitle",
    cell: (o) => (
      <div className="min-w-0 max-w-[260px]">
        <div className="truncate font-medium">{o.customerName}</div>
        <div className="truncate text-meta text-muted">
          {o.zone.name}
          <span className="wb-num text-subtle"> · {tryNormalizePhone(o.phone)?.display ?? o.phone}</span>
        </div>
      </div>
    ),
  },
  { key: "merchant", header: "Merchant", hideable: true, mobile: "meta", className: "hidden lg:table-cell", cell: (o) => <span className="block max-w-[180px] truncate text-muted">{o.merchant.name}</span> },
  {
    key: "progress",
    header: "Route",
    sortKey: "status",
    mobile: "badge",
    cell: (o) => <StageTrack status={o.status} custody={o.custody} returnStage={o.returnStage} attempts={o.attemptCount} />,
  },
  {
    key: "holder",
    header: "With",
    hideable: true,
    mobile: "hidden",
    className: "hidden xl:table-cell",
    cell: (o) => <PersonChip name={o.custodyHolder?.name ?? o.driver?.name} role={o.custodyHolder ? (o.custody === "WITH_DRIVER" ? "Driver" : o.custody === "WITH_PICKUP_AGENT" ? "Pickup" : "Last held") : o.driver ? "Driver" : undefined} />,
  },
  {
    key: "cod",
    header: "COD",
    sortKey: "cod",
    align: "end",
    mobile: "meta",
    cell: (o) => (
      <div className="text-end">
        <Money amount={o.codAmount} currency={o.currency} size="sm" />
        <div className="wb-num mt-0.5 whitespace-nowrap text-cap text-subtle">fee {fmtMoney(o.deliveryFee, o.currency)}</div>
      </div>
    ),
  },
  {
    key: "created",
    header: "Created",
    sortKey: "created",
    hideable: true,
    mobile: "meta",
    className: "hidden lg:table-cell",
    cell: (o) => (
      <div className="whitespace-nowrap">
        <div className="wb-num">{formatDate(o.createdAt)}</div>
        <div className="text-cap text-subtle">{formatRelative(o.createdAt)}</div>
      </div>
    ),
  },
];

export default async function PreviewOrdersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("orders.view.all");
  const params = await searchParams;
  const page = parsePage(sp(params, "page"));
  const view = VIEWS.find((v) => v.key === sp(params, "view")) ?? VIEWS[0]!;

  const [{ rows, total }, counts, merchants, zones] = await Promise.all([
    listOrders(actor, {
      q: sp(params, "q"),
      merchantId: sp(params, "merchant"),
      zoneId: sp(params, "zone"),
      currency: sp(params, "currency"),
      sort: sp(params, "sort"),
      page,
      pageSize: PAGE_SIZE,
      extraWhere: view.where,
    }),
    Promise.all(VIEWS.map((v) => db.order.count({ where: v.where }))),
    db.merchant.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.zone.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const filtered = ["q", "merchant", "zone", "currency"].some((k) => sp(params, k));
  const viewHref = (key: string) => {
    const u = new URLSearchParams();
    for (const k of ["q", "merchant", "zone", "currency"]) {
      const v = sp(params, k);
      if (v) u.set(k, v);
    }
    if (key !== "all") u.set("view", key);
    const s = u.toString();
    return s ? `/preview/orders?${s}` : "/preview/orders";
  };

  return (
    <Page>
      <PageTitle
        eyebrow="Operations"
        title="Shipments"
        subtitle="Every package, grouped by where it physically is"
        actions={
          hasPermission(actor.role, "orders.create") && (
            <>
              <Button asChild variant="secondary" size="sm"><Link href="/orders/import"><FileUp /> Import</Link></Button>
              <Button asChild size="sm"><Link href="/orders/new"><Plus /> New order</Link></Button>
            </>
          )
        }
      />

      <div className="mb-4 border-b border-border">
        <LinkTabs
          id="views"
          label="Views"
          items={VIEWS.map((v, i) => ({ href: viewHref(v.key), label: v.label, active: v.key === view.key, count: counts[i]!, alert: v.alert }))}
        />
      </div>

      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
        <SearchInput placeholder="Search shipments" className="lg:w-72" />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <FilterSelect param="merchant" label="Merchant" options={merchants.map((m) => ({ value: m.id, label: m.name }))} />
          <FilterSelect param="zone" label="Area" options={zones.map((z) => ({ value: z.id, label: z.name }))} />
          <FilterSelect param="currency" label="Currency" options={[{ value: "USD", label: "USD" }, { value: "LBP", label: "LBP" }]} />
          <ClearFilters params={["q", "merchant", "zone", "currency"]} />
        </div>
        <div className="flex items-center gap-3 lg:ms-auto">
          <span className="wb-num hidden whitespace-nowrap text-meta text-subtle xl:inline">{total.toLocaleString()} shown</span>
          <ColumnToggle columns={columns.filter((c) => c.hideable).map((c) => ({ key: c.key, label: String(c.header) }))} />
        </div>
      </div>

      <Reveal index={0} className="wb-table">
        <SelectionProvider>
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(o) => o.id}
            rowHref={detail}
            basePath="/preview/orders"
            searchParams={params}
            total={total}
            page={page}
            pageSize={PAGE_SIZE}
            selectable
            empty={<EmptyState icon={PackageSearch} title={filtered ? "No shipments match" : `Nothing in “${view.label}”`} description={filtered ? "Try another search or clear the filters." : undefined} />}
          />
          <BulkBar>
            <OrderBulkActions canVoid={hasPermission(actor.role, "orders.edit")} />
          </BulkBar>
        </SelectionProvider>
      </Reveal>
    </Page>
  );
}
