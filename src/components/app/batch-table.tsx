import Link from "next/link";
import type { BatchRow } from "@/server/modules/batches/queries";
import { formatDateTime, type SearchParams } from "@/lib/utils";
import { Badge } from "@/components/ui/primitives";
import { DataTable, type Column } from "./data-table";
import { EmptyState } from "./page";

export function BatchProgress({ done, total, missing }: { done: number; total: number; missing: number }) {
  const pct = total ? (done / total) * 100 : 0;
  return (
    <div className="flex min-w-[140px] items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3">
        <div className={missing ? "h-full rounded-full bg-warning" : "h-full rounded-full bg-success"} style={{ width: `${pct}%` }} />
      </div>
      <span className="tabular text-[12px] text-muted">
        {done}/{total}
      </span>
    </div>
  );
}

export function BatchTable({ rows, hrefBase, searchParams, showMerchant = true }: { rows: BatchRow[]; hrefBase?: string; searchParams: SearchParams; showMerchant?: boolean }) {
  const columns: Column<BatchRow>[] = [
    {
      key: "code",
      header: "Batch",
      mobile: "title",
      cell: (b) => (hrefBase ? <Link href={`${hrefBase}/${b.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{b.code}</Link> : <span className="font-mono text-[12.5px] font-medium">{b.code}</span>),
    },
    ...(showMerchant ? [{ key: "merchant", header: "Merchant", mobile: "subtitle" as const, cell: (b: BatchRow) => b.merchant?.name ?? <span className="text-subtle">Multiple</span> }] : []),
    { key: "assignee", header: "Assigned to", mobile: "meta", cell: (b) => b.assignee?.name ?? "—" },
    { key: "progress", header: "Scanned", mobile: "meta", cell: (b) => <BatchProgress done={b.scanned} total={b.expected} missing={b.missing} /> },
    { key: "missing", header: "Missing", align: "end", mobile: "hidden", cell: (b) => (b.missing ? <span className="tabular font-medium text-danger-fg">{b.missing}</span> : <span className="text-subtle">0</span>) },
    { key: "opened", header: "Opened", mobile: "hidden", cell: (b) => <span className="whitespace-nowrap text-muted">{formatDateTime(b.openedAt)}</span> },
    { key: "status", header: "Status", mobile: "badge", cell: (b) => <Badge tone={b.status === "OPEN" ? "warning" : b.status === "CLOSED" ? "success" : "neutral"}>{b.status.toLowerCase()}</Badge> },
  ];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(b) => b.id}
      rowHref={hrefBase ? (b) => `${hrefBase}/${b.id}` : undefined}
      basePath=""
      searchParams={searchParams}
      empty={<EmptyState title="No batches yet" />}
    />
  );
}
