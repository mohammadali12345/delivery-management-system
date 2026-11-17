import Link from "next/link";
import { Undo2 } from "lucide-react";
import type { ReturnStage } from "@/generated/prisma/enums";
import { requirePermission } from "@/server/auth/guard";
import { listOrders, type OrderRow } from "@/server/modules/orders/queries";
import { formatDate, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { CurrencyDisplay } from "@/components/app/currency";
import { ReturnStageBadge } from "@/components/app/status";

export const metadata = { title: "Returns" };

const columns: Column<OrderRow>[] = [
  { key: "tracking", header: "Order", mobile: "title", cell: (o) => <Link href={`/portal/orders/${o.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{o.trackingCode}</Link> },
  { key: "customer", header: "Recipient", mobile: "subtitle", cell: (o) => <span className="font-medium">{o.customerName}</span> },
  { key: "cod", header: "COD", align: "end", mobile: "meta", cell: (o) => <CurrencyDisplay amount={o.codAmount} currency={o.currency} /> },
  { key: "stage", header: "Return", mobile: "badge", cell: (o) => <ReturnStageBadge stage={o.returnStage} /> },
  { key: "created", header: "Registered", cell: (o) => <span className="text-muted">{formatDate(o.createdAt)}</span> },
];

const OPEN: ReturnStage[] = ["RETURN_PENDING", "RETURNING_TO_WAREHOUSE", "RECEIVED_AT_WAREHOUSE", "READY_FOR_MERCHANT"];

export default async function PortalReturns({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("portal.access");
  const params = await searchParams;
  const page = parsePage(sp(params, "page"));
  const done = sp(params, "view") === "done";
  // Scoped to this merchant by listOrders → orderScope.
  const { rows, total } = await listOrders(actor, { page, pageSize: 20, extraWhere: { status: "CANCELLED", returnStage: done ? { in: ["RETURNED_TO_MERCHANT", "CLOSED"] } : { in: OPEN } } });
  return (
    <>
      <PageHeader title="Returns" description="Cancelled orders on their way back to you. A package is returned only when it is scanned at hand-over." />
      <LinkTabs id="portal-returns" items={[{ href: "/portal/returns", label: "On the way back", active: !done }, { href: "/portal/returns?view=done", label: "Returned to you", active: done }]} />
      <div className="mt-4">
        <DataTable rows={rows} columns={columns} rowKey={(o) => o.id} rowHref={(o) => `/portal/orders/${o.id}`} basePath="/portal/returns" searchParams={params} total={total} page={page} pageSize={20} empty={<EmptyState icon={Undo2} title={done ? "No returned packages" : "Nothing on the way back"} />} />
      </div>
    </>
  );
}
