import Link from "next/link";
import { CircleHelp, History, Undo2, Warehouse } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listOrders } from "@/server/modules/orders/queries";
import { AWAITING_DISPATCH, IN_WAREHOUSE, inventoryByMerchant, inventorySummary, LOST, MISSING, receivingHistory, RETURNS_HELD } from "@/server/modules/warehouse/inventory";
import { addDays, formatDateTime, parseBusinessDate, sp, type SearchParams } from "@/lib/utils";
import { parsePage, withParams } from "@/lib/url";
import { Card } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { OrderTable, type OrderColumnKey } from "@/components/app/order-table";
import { DataTable, type Column } from "@/components/app/data-table";
import { CustodyBadge } from "@/components/app/status";
import { ClearFilters, DateInputsFilter, FilterSelect, SearchInput } from "@/components/app/table-client";

export const metadata = { title: "Warehouse inventory" };

const VIEWS = {
  all: { label: "In warehouse", where: IN_WAREHOUSE, sort: "created:desc", columns: ["tracking", "customer", "merchant", "cod", "status", "received"] },
  recent: { label: "Recently received", where: IN_WAREHOUSE, sort: "received:desc", columns: ["tracking", "customer", "merchant", "cod", "status", "received"] },
  awaiting: { label: "Awaiting dispatch", where: AWAITING_DISPATCH, sort: "received:asc", columns: ["tracking", "customer", "merchant", "cod", "status", "received"] },
  returns: { label: "Returns held", where: RETURNS_HELD, sort: "created:desc", columns: ["tracking", "customer", "merchant", "returnStage", "received"] },
  missing: { label: "Missing", where: MISSING, sort: "created:desc", columns: ["tracking", "customer", "merchant", "status", "holder", "received"] },
  lost: { label: "Lost", where: LOST, sort: "created:desc", columns: ["tracking", "customer", "merchant", "holder", "received"] },
} satisfies Record<string, { label: string; where: Prisma.OrderWhereInput; sort: string; columns: OrderColumnKey[] }>;
type View = keyof typeof VIEWS | "merchants" | "history";

export default async function InventoryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("warehouse.view");
  const params = await searchParams;
  const raw = sp(params, "view") ?? "all";
  const view: View = raw in VIEWS || raw === "merchants" || raw === "history" ? (raw as View) : "all";
  const page = parsePage(sp(params, "page"));
  const from = parseBusinessDate(sp(params, "from"));
  const toDay = parseBusinessDate(sp(params, "to"));
  const to = toDay ? addDays(toDay, 1) : undefined;
  const age = Number(sp(params, "age") ?? 0);

  const [summary, merchants, zones] = await Promise.all([
    inventorySummary(),
    db.merchant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.zone.findMany({ orderBy: [{ sortOrder: "asc" }], select: { id: true, name: true } }),
  ]);

  const tab = (v: View, label: string, count?: number) => ({ href: withParams("/warehouse/inventory", {}, { view: v === "all" ? null : v }), label, active: view === v, count });

  return (
    <PageBody>
      <PageHeader title="Warehouse inventory" description="Counts come from physical custody records — a package is in inventory only after a warehouse receipt scan." />
      <LinkTabs
        id="inventory"
        items={[
          tab("all", "In warehouse", summary.inWarehouse),
          tab("merchants", "By merchant"),
          tab("recent", "Recently received", summary.receivedToday),
          tab("awaiting", "Awaiting dispatch", summary.awaiting),
          tab("returns", "Returns held", summary.returnsHeld),
          tab("missing", "Missing", summary.missing),
          ...(summary.lost ? [tab("lost", "Lost", summary.lost)] : []),
          tab("history", "Receiving history"),
        ]}
      />
      {view === "merchants" ? (
        <ByMerchant />
      ) : view === "history" ? (
        <HistoryView params={params} page={page} from={from} to={to} merchants={merchants} />
      ) : (
        <ListView view={view} params={params} page={page} from={from} to={to} age={age} merchants={merchants} zones={zones} actor={actor} />
      )}
    </PageBody>
  );
}

function Filters({ merchants, zones, withAge }: { merchants: { id: string; name: string }[]; zones?: { id: string; name: string }[]; withAge?: boolean }) {
  return (
    <div className="mb-3 flex flex-col gap-2 xl:flex-row xl:items-center">
      <SearchInput placeholder="Barcode, tracking code or recipient…" />
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect param="merchant" label="Merchant" options={merchants.map((m) => ({ value: m.id, label: m.name }))} />
        {zones && <FilterSelect param="zone" label="Area" options={zones.map((z) => ({ value: z.id, label: z.name }))} />}
        {withAge && <FilterSelect param="age" label="Age" allLabel="Any" options={[{ value: "1", label: "> 1 day" }, { value: "3", label: "> 3 days" }, { value: "7", label: "> 7 days" }]} />}
        <DateInputsFilter label="Received" />
        <ClearFilters params={["q", "merchant", "zone", "age", "from", "to"]} />
      </div>
    </div>
  );
}

async function ListView({
  view, params, page, from, to, age, merchants, zones, actor,
}: {
  view: keyof typeof VIEWS; params: SearchParams; page: number; from?: Date; to?: Date; age: number;
  merchants: { id: string; name: string }[]; zones: { id: string; name: string }[]; actor: Awaited<ReturnType<typeof requirePermission>>;
}) {
  const v = VIEWS[view];
  const received: Prisma.DateTimeNullableFilter = {
    ...(from ? { gte: from } : {}),
    ...(to ? { lt: to } : {}),
    ...(age > 0 ? { lt: addDays(new Date(), -age) } : {}),
  };
  const recentFloor = view === "recent" && !from ? { gte: addDays(new Date(), -1) } : {};
  const sort = sp(params, "sort") ?? v.sort;
  const { rows, total } = await listOrders(actor, {
    q: sp(params, "q"),
    merchantId: sp(params, "merchant"),
    zoneId: sp(params, "zone"),
    sort,
    page,
    pageSize: 25,
    extraWhere: { AND: [v.where, Object.keys(received).length || Object.keys(recentFloor).length ? { receivedAt: { ...recentFloor, ...received } } : {}] },
  });
  return (
    <>
      {view === "missing" && (
        <Card className="mb-3 flex items-start gap-3 border-danger/30 bg-danger-soft/50 px-4 py-3 text-[12.5px] text-danger-fg">
          <CircleHelp className="mt-0.5 size-4 shrink-0" />
          <span>Packages expected at a warehouse receipt that were never scanned. &ldquo;Held by&rdquo; is the last person responsible. Scanning one in any receipt (an exceptions receipt works) records it as found. An operations manager can also open the order to mark it found or declare it lost.</span>
        </Card>
      )}
      <Filters merchants={merchants} zones={zones} withAge={view !== "recent"} />
      <OrderTable
        rows={rows}
        total={total}
        page={page}
        pageSize={25}
        basePath="/warehouse/inventory"
        searchParams={params}
        columns={v.columns}
        empty={
          <EmptyState
            icon={view === "missing" ? CircleHelp : view === "returns" ? Undo2 : Warehouse}
            title={view === "missing" ? "No missing packages" : view === "recent" ? "Nothing received in the last 24 hours" : "Nothing here"}
            description="Packages appear here once a warehouse receipt scan records them."
          />
        }
      />
    </>
  );
}

async function ByMerchant() {
  const rows = await inventoryByMerchant();
  const max = rows[0]?.total ?? 1;
  if (!rows.length) return <EmptyState icon={Warehouse} title="The warehouse is empty" />;
  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-[minmax(0,1fr)_80px_80px_80px] gap-3 border-b border-border bg-surface-2 px-4 py-2 text-[12px] font-medium text-muted">
        <span>Merchant</span>
        <span className="text-end">To dispatch</span>
        <span className="text-end">Returns</span>
        <span className="text-end">Total</span>
      </div>
      <ul className="divide-y divide-border">
        {rows.map((m) => (
          <li key={m.id}>
            <Link href={withParams("/warehouse/inventory", {}, { merchant: m.id })} className="grid grid-cols-[minmax(0,1fr)_80px_80px_80px] items-center gap-3 px-4 py-2.5 text-[13px] transition-colors hover:bg-surface-2">
              <span className="min-w-0">
                <span className="block truncate font-medium">{m.name} <span className="font-mono text-[11.5px] text-subtle">{m.code}</span></span>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <span className="block h-full rounded-full bg-primary/80" style={{ width: `${(m.total / max) * 100}%` }} />
                </span>
              </span>
              <span className="tabular text-end">{m.dispatchable}</span>
              <span className="tabular text-end text-muted">{m.returns}</span>
              <span className="tabular text-end font-semibold">{m.total}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

type HistoryRow = Awaited<ReturnType<typeof receivingHistory>>["rows"][number];

async function HistoryView({ params, page, from, to, merchants }: { params: SearchParams; page: number; from?: Date; to?: Date; merchants: { id: string; name: string }[] }) {
  const { rows, total } = await receivingHistory({ q: sp(params, "q"), merchantId: sp(params, "merchant"), from, to, page, pageSize: 30 });
  const columns: Column<HistoryRow>[] = [
    { key: "at", header: "Received", mobile: "meta", cell: (r) => <span className="whitespace-nowrap text-muted">{formatDateTime(r.createdAt)}</span> },
    {
      key: "order",
      header: "Order",
      mobile: "title",
      cell: (r) => (
        <div>
          <Link href={`/orders/${r.order.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{r.order.trackingCode}</Link>
          <div className="font-mono text-[11.5px] text-subtle">{r.order.barcode}</div>
        </div>
      ),
    },
    { key: "merchant", header: "Merchant", mobile: "subtitle", cell: (r) => r.order.merchant.name },
    { key: "from", header: "Handed over by", mobile: "meta", cell: (r) => r.fromHolder?.name ?? (r.fromCustody === "MISSING" ? "Found (was missing)" : "—") },
    { key: "receipt", header: "Receipt", mobile: "meta", cell: (r) => (r.batch ? <Link href={`/warehouse/receive/${r.batch.id}`} className="font-mono text-[12px] hover:text-primary">{r.batch.code}</Link> : "—") },
    { key: "by", header: "Scanned by", mobile: "hidden", cell: (r) => r.actor.name },
    { key: "now", header: "Now", mobile: "badge", cell: (r) => <CustodyBadge custody={r.order.custody} /> },
  ];
  return (
    <>
      <Filters merchants={merchants} />
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/orders/${r.order.id}`}
        basePath="/warehouse/inventory"
        searchParams={params}
        total={total}
        page={page}
        pageSize={30}
        empty={<EmptyState icon={History} title="No receipts in this range" />}
      />
    </>
  );
}
