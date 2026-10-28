import Link from "next/link";
import { Plus, Store } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { tryNormalizePhone } from "@/domain/phone";
import { requirePermission } from "@/server/auth/guard";
import { listMerchants } from "@/server/modules/merchants/service";
import { formatPercent, sp, type SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/primitives";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { FilterSelect, SearchInput } from "@/components/app/table-client";

export const metadata = { title: "Merchants" };

type Row = Awaited<ReturnType<typeof listMerchants>>[number];

const STATUS_TONE = { ACTIVE: "success", PAUSED: "warning", ARCHIVED: "neutral" } as const;

const columns: Column<Row>[] = [
  {
    key: "name",
    header: "Merchant",
    mobile: "title",
    cell: (m) => (
      <div className="flex items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-surface-3 to-surface-2 font-mono text-[11px] font-semibold text-muted ring-1 ring-border">{m.code}</span>
        <div className="min-w-0">
          <Link href={`/merchants/${m.id}`} className="block truncate font-medium hover:text-primary">{m.name}</Link>
          <div className="truncate text-[12px] text-muted">{m.contactName ?? "—"}</div>
        </div>
      </div>
    ),
  },
  { key: "phone", header: "Phone", mobile: "subtitle", cell: (m) => <span className="whitespace-nowrap text-muted">{tryNormalizePhone(m.phone)?.display ?? m.phone}</span> },
  { key: "zone", header: "Area", mobile: "meta", cell: (m) => m.zone?.name ?? <span className="text-subtle">—</span> },
  { key: "open", header: "Open orders", align: "end", mobile: "meta", cell: (m) => <span className="tabular">{m.openOrders}</span> },
  { key: "last30", header: "Last 30 days", align: "end", cell: (m) => <span className="tabular">{m.last30}</span> },
  { key: "total", header: "All time", align: "end", cell: (m) => <span className="tabular text-muted">{m.totalOrders}</span> },
  { key: "rate", header: "Success", align: "end", cell: (m) => <span className="tabular">{formatPercent(m.successRate, 0)}</span> },
  { key: "status", header: "Status", mobile: "badge", cell: (m) => <Badge tone={STATUS_TONE[m.status]}>{m.status.toLowerCase()}</Badge> },
];

export default async function MerchantsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("merchants.view");
  const params = await searchParams;
  const rows = await listMerchants(actor, { q: sp(params, "q"), status: sp(params, "status") });
  const canManage = hasPermission(actor.role, "merchants.manage");

  return (
    <PageBody>
      <PageHeader
        title="Merchants"
        description="Shops and online stores whose packages you deliver."
        actions={canManage && <Button asChild><Link href="/merchants/new"><Plus /> New merchant</Link></Button>}
      />
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <SearchInput placeholder="Search merchants…" />
        <FilterSelect param="status" label="Status" allLabel="Active & paused" options={[{ value: "ACTIVE", label: "Active" }, { value: "PAUSED", label: "Paused" }, { value: "ARCHIVED", label: "Archived" }]} />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(m) => m.id}
        rowHref={(m) => `/merchants/${m.id}`}
        basePath="/merchants"
        searchParams={params}
        empty={<EmptyState icon={Store} title="No merchants found" description={canManage ? "Add your first merchant to start registering orders." : undefined} />}
      />
    </PageBody>
  );
}
