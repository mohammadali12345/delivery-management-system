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

export function BatchTable({ rows, hrefBase, searchParams, showMerchant = true, assigneeHeader = "Assigned to" }: { rows: BatchRow[]; hrefBase?: string; searchParams: SearchParams; showMerchant?: boolean; assigneeHeader?: string }) {
  const columns: Column<BatchRow>[] = [
    {
      key: "code",
      header: "Batch",
      mobile: "title",
      cell: (b) => (hrefBase ? <Link href={`${hrefBase}/${b.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{b.code}</Link> : <span className="font-mono text-[12.5px] font-medium">{b.code}</span>),
    },
    ...(showMerchant ? [{ key: "merchant", header: "Merchant", mobile: "subtitle" as const, cell: (b: BatchRow) => b.merchant?.name ?? <span className="text-subtle">Multiple</span> }] : []),
    { key: "assignee", header: assigneeHeader, mobile: "meta", cell: (b) => b.assignee?.name ?? "—" },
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

/** Card for an open batch: who, where, and how far along. */
export function BatchCard({ batch, href, title, subtitle }: { batch: BatchRow; href: string; title?: React.ReactNode; subtitle?: React.ReactNode }) {
  const pct = batch.expected ? Math.round((batch.scanned / batch.expected) * 100) : 0;
  return (
    <Link
      href={href}
      className="group block rounded-lg border border-border bg-surface p-4 shadow-xs transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-px hover:border-border-strong hover:shadow-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ring)] motion-reduce:transition-none motion-reduce:hover:translate-y-0"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-mono text-[12.5px] font-medium text-muted group-hover:text-primary">{batch.code}</div>
          <div className="mt-0.5 truncate text-[15px] font-semibold tracking-[-0.01em]">{title ?? batch.merchant?.name ?? "Warehouse receipt"}</div>
          <div className="mt-0.5 truncate text-[12.5px] text-muted">{subtitle ?? batch.assignee?.name ?? "Unassigned"}</div>
        </div>
        <span className="tabular rounded-full bg-primary-soft px-2 py-0.5 text-[12px] font-semibold text-primary-soft-fg">{pct}%</span>
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full rounded-full bg-success transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-2 flex justify-between text-[12px] text-muted">
        <span><span className="tabular font-medium text-fg">{batch.scanned}</span> / <span className="tabular">{batch.expected}</span> scanned</span>
        <span className="tabular">{batch.pending} remaining{batch.unexpected ? ` · ${batch.unexpected} extra` : ""}</span>
      </div>
      <div className="mt-3 text-[11.5px] text-subtle">Opened {formatDateTime(batch.openedAt)}</div>
    </Link>
  );
}
