// Shared order table used by Orders, Merchant profile, Warehouse inventory, Driver details, Returns.
import Link from "next/link";
import type { OrderRow } from "@/server/modules/orders/queries";
import { formatDate, formatDateTime } from "@/lib/utils";
import { DataTable, type Column } from "./data-table";
import { CurrencyDisplay } from "./currency";
import { CustodyBadge, OrderStatusBadge, ReturnStageBadge } from "./status";
import type { SearchParams } from "@/lib/utils";

const ALL: Record<string, Column<OrderRow>> = {
  tracking: {
    key: "tracking",
    header: "Order",
    mobile: "title",
    cell: (o) => (
      <div>
        <Link href={`/orders/${o.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{o.trackingCode}</Link>
        <div className="font-mono text-[11.5px] text-subtle">{o.barcode}</div>
      </div>
    ),
  },
  customer: {
    key: "customer",
    header: "Recipient",
    mobile: "subtitle",
    cell: (o) => (
      <div className="max-w-[220px]">
        <div className="truncate font-medium">{o.customerName}</div>
        <div className="truncate text-[12px] text-muted">{o.zone.name}</div>
      </div>
    ),
  },
  merchant: { key: "merchant", header: "Merchant", mobile: "meta", cell: (o) => <span className="whitespace-nowrap">{o.merchant.name}</span> },
  cod: { key: "cod", header: "COD", align: "end", mobile: "meta", cell: (o) => <CurrencyDisplay amount={o.codAmount} currency={o.currency} className="font-medium" /> },
  status: { key: "status", header: "Status", mobile: "badge", cell: (o) => <OrderStatusBadge status={o.status} /> },
  custody: { key: "custody", header: "Custody", mobile: "hidden", cell: (o) => <CustodyBadge custody={o.custody} /> },
  returnStage: { key: "returnStage", header: "Return", mobile: "meta", cell: (o) => <ReturnStageBadge stage={o.returnStage} /> },
  driver: { key: "driver", header: "Driver", mobile: "hidden", cell: (o) => o.driver?.name ?? <span className="text-subtle">—</span> },
  holder: { key: "holder", header: "Held by", mobile: "meta", cell: (o) => o.custodyHolder?.name ?? <span className="text-subtle">—</span> },
  received: { key: "received", header: "Received", mobile: "meta", cell: (o) => (o.receivedAt ? <span className="whitespace-nowrap text-muted">{formatDateTime(o.receivedAt)}</span> : <span className="text-subtle">—</span>) },
  created: { key: "created", header: "Created", mobile: "meta", cell: (o) => <span className="whitespace-nowrap text-muted">{formatDate(o.createdAt)}</span> },
};

export type OrderColumnKey = keyof typeof ALL;

export function OrderTable({
  rows,
  total,
  page,
  pageSize,
  basePath,
  searchParams,
  columns,
  empty,
}: {
  rows: OrderRow[];
  total: number;
  page: number;
  pageSize: number;
  basePath: string;
  searchParams: SearchParams;
  columns: OrderColumnKey[];
  empty?: React.ReactNode;
}) {
  return (
    <DataTable
      rows={rows}
      columns={columns.map((c) => ALL[c]!)}
      rowKey={(o) => o.id}
      rowHref={(o) => `/orders/${o.id}`}
      basePath={basePath}
      searchParams={searchParams}
      total={total}
      page={page}
      pageSize={pageSize}
      empty={empty}
    />
  );
}
