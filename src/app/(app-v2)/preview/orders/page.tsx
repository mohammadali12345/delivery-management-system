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
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { ClearFilters, ColumnToggle, FilterSelect, SearchInput, SelectionProvider, BulkBar } from "@/components/app/table-client";
import { CurrencyDisplay } from "@/components/app/currency";
import { OrderBulkActions } from "@/app/(app)/orders/bulk-actions";
import { PageTitle } from "@/components/v2/ui";
import { PersonChip, StageTrack } from "@/components/v2/shipment";

export const metadata = { title: "Orders (preview)" };
const PAGE_SIZE = 25;

/** Saved views: each package belongs to the view of where it physically is. */
const VIEWS: { key: string; label: string; where: Prisma.OrderWhereInput }[] = [
  { key: "all", label: "All", where: {} },
  { key: "pending", label: "Pending pickup", where: { status: { in: ["REGISTERED", "PENDING_VALIDATION"] } } },
  { key: "transit", label: "In transit", where: { custody: "WITH_PICKUP_AGENT" } },
  { key: "warehouse", label: "In warehouse", where: { custody: "AT_WAREHOUSE", status: { not: "CANCELLED" } } },
  { key: "out", label: "Out for delivery", where: { custody: "WITH_DRIVER", status: { not: "CANCELLED" } } },
  { key: "delivered", label: "Delivered", where: { status: "DELIVERED" } },
  { key: "returns", label: "Returns", where: { status: "CANCELLED" } },
  { key: "exceptions", label: "Needs attention", where: { OR: [{ custody: { in: ["MISSING", "LOST"] } }, { codDiscrepancy: true }, { cancelRequestedAt: { not: null } }] } },
];

const columns: Column<OrderRow>[] = [
  {
    key: "tracking",
    header: "Shipment",
    sortKey: "tracking",
    mobile: "title",
    cell: (o) => (
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <Link href={`/orders/${o.id}`} className="font-mono text-[12.5px] font-semibold tracking-[-0.01em] hover:text-primary">{o.trackingCode}</Link>
          {o.codDiscrepancy && <CircleAlert className="size-3.5 text-danger" aria-label="COD collected differs" />}
          {o.cancelRequestedAt && <Hand className="size-3.5 text-warning" aria-label="Cancellation requested" />}
        </div>
        <div className="mt-0.5 inline-flex rounded border border-border bg-surface-2 px-1 font-mono text-[11px] leading-[16px] text-muted">{o.barcode}</div>
      </div>
    ),
  },
  {
    key: "customer",
    header: "Recipient",
    sortKey: "customer",
    mobile: "subtitle",
    cell: (o) => (
      <div className="min-w-0 max-w-[230px]">
        <div className="truncate font-medium">{o.customerName}</div>
        <div className="truncate text-[12px] text-muted">
          {o.zone.name}
          <span className="text-subtle"> · {tryNormalizePhone(o.phone)?.display ?? o.phone}</span>
        </div>
      </div>
    ),
  },
  { key: "merchant", header: "Merchant", hideable: true, mobile: "meta", cell: (o) => <span className="block max-w-[160px] truncate">{o.merchant.name}</span> },
  {
    key: "progress",
    header: "Progress",
    sortKey: "status",
    mobile: "badge",
    cell: (o) => <StageTrack status={o.status} custody={o.custody} returnStage={o.returnStage} attempts={o.attemptCount} />,
  },
  {
    key: "holder",
    header: "With",
    hideable: true,
    mobile: "hidden",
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
        <CurrencyDisplay amount={o.codAmount} currency={o.currency} className="font-semibold" />
        <div className="text-[11px] text-subtle">fee <CurrencyDisplay amount={o.deliveryFee} currency={o.currency} /></div>
      </div>
    ),
  },
  {
    key: "created",
    header: "Created",
    sortKey: "created",
    hideable: true,
    mobile: "meta",
    cell: (o) => (
      <div className="whitespace-nowrap">
        <div>{formatDate(o.createdAt)}</div>
        <div className="text-[11px] text-subtle">{formatRelative(o.createdAt)}</div>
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
    <div className="mx-auto w-full max-w-[1480px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
      <PageTitle
        title="Shipments"
        subtitle="Find any package by tracking code, barcode, recipient or phone. Views follow where the package physically is."
        actions={
          hasPermission(actor.role, "orders.create") && (
            <>
              <Button asChild variant="secondary" size="sm"><Link href="/orders/import"><FileUp /> Import</Link></Button>
              <Button asChild size="sm"><Link href="/orders/new"><Plus /> New order</Link></Button>
            </>
          )
        }
      />

      <nav aria-label="Views" className="-mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-border px-1 scrollbar-thin">
        {VIEWS.map((v, i) => {
          const active = v.key === view.key;
          return (
            <Link
              key={v.key}
              href={viewHref(v.key)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative -mb-px inline-flex h-9 shrink-0 items-center gap-1.5 border-b-2 px-2.5 text-[13px] font-medium transition-colors",
                active ? "border-[var(--text)] text-fg" : "border-transparent text-muted hover:text-fg",
              )}
            >
              {v.label}
              <span className={cn("tabular rounded-full px-1.5 text-[11px]", v.key === "exceptions" && counts[i]! > 0 ? "bg-danger-soft text-danger-fg" : "bg-surface-3 text-muted")}>{counts[i]!.toLocaleString()}</span>
            </Link>
          );
        })}
      </nav>

      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
        <SearchInput placeholder="Tracking code, barcode, recipient or phone…" />
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect param="merchant" label="Merchant" options={merchants.map((m) => ({ value: m.id, label: m.name }))} />
          <FilterSelect param="zone" label="Area" options={zones.map((z) => ({ value: z.id, label: z.name }))} />
          <FilterSelect param="currency" label="Currency" options={[{ value: "USD", label: "USD" }, { value: "LBP", label: "LBP" }]} />
          <ClearFilters params={["q", "merchant", "zone", "currency"]} />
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
    </div>
  );
}
