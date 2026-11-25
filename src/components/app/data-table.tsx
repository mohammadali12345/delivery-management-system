// Server-rendered enterprise table: URL-driven sort/pagination/column visibility,
// card layout on mobile, optional bulk selection (client islands).
import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown } from "lucide-react";
import { cn, sp, type SearchParams } from "@/lib/utils";
import { withParams } from "@/lib/url";
import { EmptyState } from "./page";
import { HeaderCheckbox, RowCheckbox, RowLink } from "./table-client";

export type Column<T> = {
  key: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  className?: string;
  align?: "start" | "end";
  sortKey?: string;
  /** Can be hidden through the column menu. */
  hideable?: boolean;
  /** Role in the mobile card layout. */
  mobile?: "title" | "subtitle" | "badge" | "meta" | "hidden";
};

type Props<T> = {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  rowHref?: (row: T) => string;
  basePath: string;
  searchParams: SearchParams;
  total?: number;
  page?: number;
  pageSize?: number;
  selectable?: boolean;
  empty?: React.ReactNode;
  className?: string;
};

export function hiddenColumns(searchParams: SearchParams) {
  return new Set((sp(searchParams, "hide") ?? "").split(",").filter(Boolean));
}

function SortHeader({ col, basePath, searchParams }: { col: Column<unknown>; basePath: string; searchParams: SearchParams }) {
  const [field, dir] = (sp(searchParams, "sort") ?? "").split(":");
  const active = field === col.sortKey;
  const nextDir = active && dir === "asc" ? "desc" : "asc";
  const Icon = !active ? ChevronsUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <Link
      href={withParams(basePath, searchParams, { sort: `${col.sortKey}:${nextDir}` })}
      className={cn("inline-flex items-center gap-1 transition-colors hover:text-fg", active && "text-fg")}
      scroll={false}
    >
      {col.header}
      <Icon className={cn("size-3", !active && "opacity-40")} aria-hidden />
    </Link>
  );
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  rowHref,
  basePath,
  searchParams,
  total,
  page = 1,
  pageSize = 25,
  selectable,
  empty,
  className,
}: Props<T>) {
  const hidden = hiddenColumns(searchParams);
  const visible = columns.filter((c) => !hidden.has(c.key));
  const ids = rows.map(rowKey);

  if (rows.length === 0) {
    return <div className={cn("rounded-lg border border-border bg-surface", className)}>{empty ?? <EmptyState title="Nothing here yet" />}</div>;
  }

  const title = columns.find((c) => c.mobile === "title");
  const subtitle = columns.find((c) => c.mobile === "subtitle");
  const badge = columns.find((c) => c.mobile === "badge");
  const metas = columns.filter((c) => c.mobile === "meta");

  return (
    <div data-slot="card" className={cn("overflow-hidden rounded-lg border border-border bg-surface shadow-xs", className)}>
      {/* Desktop / tablet */}
      <div className="scrollbar-thin hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-border bg-surface-2/70">
              {selectable && (
                <th className="w-10 px-3 py-2.5">
                  <HeaderCheckbox ids={ids} />
                </th>
              )}
              {visible.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    "whitespace-nowrap px-3 py-2.5 text-start text-[11.5px] font-medium uppercase tracking-[0.04em] text-muted first:ps-4 last:pe-4",
                    col.align === "end" && "text-end",
                    col.className,
                  )}
                >
                  {col.sortKey ? <SortHeader col={col as Column<unknown>} basePath={basePath} searchParams={searchParams} /> : col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => {
              const id = rowKey(row);
              const cells = (
                <>
                  {selectable && (
                    <td className="w-10 px-3 py-2.5" onClick={undefined}>
                      <RowCheckbox id={id} />
                    </td>
                  )}
                  {visible.map((col) => (
                    <td
                      key={col.key}
                      className={cn("px-3 py-2.5 align-middle text-fg first:ps-4 last:pe-4", col.align === "end" && "text-end", col.className)}
                    >
                      {col.cell(row)}
                    </td>
                  ))}
                </>
              );
              return rowHref ? (
                <RowLink key={id} href={rowHref(row)} id={id}>
                  {cells}
                </RowLink>
              ) : (
                <tr key={id} className="transition-colors hover:bg-surface-2">
                  {cells}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y divide-border md:hidden">
        {rows.map((row) => {
          const inner = (
            <div className="flex flex-col gap-1.5 px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {title && <div className="truncate font-medium">{title.cell(row)}</div>}
                  {subtitle && <div className="truncate text-[12.5px] text-muted">{subtitle.cell(row)}</div>}
                </div>
                {badge && <div className="shrink-0">{badge.cell(row)}</div>}
              </div>
              {metas.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
                  {metas.map((m) => (
                    <span key={m.key} className="inline-flex items-center gap-1">
                      {m.cell(row)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
          // Stretched-link overlay: the whole card is tappable without nesting <a> inside <a>.
          return (
            <li key={rowKey(row)} className="relative active:bg-surface-2">
              {rowHref ? <div className="pointer-events-none">{inner}</div> : inner}
              {rowHref && <Link href={rowHref(row)} className="absolute inset-0" aria-label="Open" />}
            </li>
          );
        })}
      </ul>

      {total !== undefined && <Pagination total={total} page={page} pageSize={pageSize} basePath={basePath} searchParams={searchParams} />}
    </div>
  );
}

export function Pagination({
  total,
  page,
  pageSize,
  basePath,
  searchParams,
}: {
  total: number;
  page: number;
  pageSize: number;
  basePath: string;
  searchParams: SearchParams;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const window = [page - 2, page - 1, page, page + 1, page + 2].filter((p) => p >= 1 && p <= pages);
  const link = (p: number) => withParams(basePath, searchParams, { page: p === 1 ? null : p });
  const btn = "grid h-8 min-w-8 place-items-center rounded-md px-2 text-[12.5px] transition-colors";
  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-border bg-surface-2/50 px-4 py-2.5 sm:flex-row">
      <p className="text-[12.5px] text-muted">
        Showing <span className="tabular font-medium text-fg">{from.toLocaleString()}</span>–
        <span className="tabular font-medium text-fg">{to.toLocaleString()}</span> of{" "}
        <span className="tabular font-medium text-fg">{total.toLocaleString()}</span>
      </p>
      <nav className="flex items-center gap-1" aria-label="Pagination">
        {page > 1 ? (
          <Link href={link(page - 1)} className={cn(btn, "text-muted hover:bg-surface-3 hover:text-fg")} aria-label="Previous page" scroll={false}>
            <ChevronLeft className="size-4 rtl-flip" />
          </Link>
        ) : (
          <span className={cn(btn, "text-subtle opacity-50")} aria-hidden>
            <ChevronLeft className="size-4 rtl-flip" />
          </span>
        )}
        {window.map((p) => (
          <Link
            key={p}
            href={link(p)}
            scroll={false}
            aria-current={p === page ? "page" : undefined}
            className={cn(btn, "tabular", p === page ? "bg-surface font-medium text-fg shadow-xs ring-1 ring-border" : "text-muted hover:bg-surface-3 hover:text-fg")}
          >
            {p}
          </Link>
        ))}
        {page < pages ? (
          <Link href={link(page + 1)} className={cn(btn, "text-muted hover:bg-surface-3 hover:text-fg")} aria-label="Next page" scroll={false}>
            <ChevronRight className="size-4 rtl-flip" />
          </Link>
        ) : (
          <span className={cn(btn, "text-subtle opacity-50")} aria-hidden>
            <ChevronRight className="size-4 rtl-flip" />
          </span>
        )}
      </nav>
    </div>
  );
}
