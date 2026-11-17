import { CircleHelp, Store, TriangleAlert, Truck, Undo2, Warehouse } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import type { ReturnStage } from "@/generated/prisma/enums";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listBatches } from "@/server/modules/batches/queries";
import { MAX_FAILED_ATTEMPTS } from "@/server/modules/delivery/service";
import { listOrders } from "@/server/modules/orders/queries";
import { checkInCandidates, handoverCandidates, handoverEmployees } from "@/server/modules/returns/queries";
import { sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { OrderTable } from "@/components/app/order-table";
import { BatchCard, BatchTable } from "@/components/app/batch-table";
import { FilterSelect } from "@/components/app/table-client";
import { RETURN_STAGE } from "@/components/app/status";
import { StartCheckIn, StartHandover } from "./start-dialogs";

export const metadata = { title: "Returns" };

type View = "requests" | "returns" | "checkins" | "handovers";
const OPEN_STAGES: ReturnStage[] = ["RETURN_PENDING", "RETURNING_TO_WAREHOUSE", "RECEIVED_AT_WAREHOUSE", "READY_FOR_MERCHANT"];

export default async function ReturnsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("returns.view");
  const params = await searchParams;
  const page = parsePage(sp(params, "page"));
  const v = sp(params, "view");
  const view: View = v === "returns" || v === "checkins" || v === "handovers" ? v : "requests";
  const stage = sp(params, "stage") as ReturnStage | undefined;
  const mine = actor.role === "PICKUP" ? actor.id : undefined;
  const canCheckIn = hasPermission(actor.role, "returns.scan");
  const canHandover = hasPermission(actor.role, "returns.handover");

  const review: Prisma.OrderWhereInput = {
    OR: [{ cancelRequestedAt: { not: null } }, { status: { in: ["ATTEMPTED", "POSTPONED"] }, attemptCount: { gte: MAX_FAILED_ATTEMPTS } }],
  };
  const [byStage, withDriver, missing, reviewCount, list, openCheckIns, openHandovers, history, drivers, merchants, employees] = await Promise.all([
    db.order.groupBy({ by: ["returnStage"], where: { status: "CANCELLED", custody: { not: "MISSING" } }, _count: true }),
    db.order.count({ where: { status: "CANCELLED", custody: "WITH_DRIVER" } }),
    db.order.count({ where: { status: "CANCELLED", custody: "MISSING" } }),
    db.order.count({ where: review }),
    view === "requests"
      ? listOrders(actor, { page, pageSize: 20, sort: "created:asc", extraWhere: review })
      : view === "returns"
        ? listOrders(actor, { page, pageSize: 20, extraWhere: { status: "CANCELLED", returnStage: stage ? stage : { in: OPEN_STAGES } } })
        : Promise.resolve({ rows: [], total: 0 }),
    canCheckIn ? listBatches("RETURN_RECEIPT", { status: "OPEN" }) : Promise.resolve([]),
    listBatches("MERCHANT_RETURN", { status: "OPEN", assigneeId: mine }),
    view === "checkins" ? listBatches("RETURN_RECEIPT", { notStatus: "OPEN", take: 100 }) : view === "handovers" ? listBatches("MERCHANT_RETURN", { notStatus: "OPEN", assigneeId: mine, take: 100 }) : Promise.resolve([]),
    canCheckIn ? checkInCandidates() : Promise.resolve([]),
    canHandover ? handoverCandidates() : Promise.resolve([]),
    canHandover && !mine ? handoverEmployees() : Promise.resolve([]),
  ]);
  const c = (s: ReturnStage[]) => byStage.filter((r) => s.includes(r.returnStage)).reduce((a, r) => a + r._count, 0);

  const tabs = [
    { href: "/returns", label: "Needs decision", active: view === "requests", count: reviewCount },
    { href: "/returns?view=returns", label: "Open returns", active: view === "returns" },
    ...(canCheckIn ? [{ href: "/returns?view=checkins", label: "Check-in history", active: view === "checkins" }] : []),
    { href: "/returns?view=handovers", label: "Handover history", active: view === "handovers" },
  ];

  return (
    <PageBody>
      <PageHeader
        title="Returns"
        description="Cancelled orders are tracked separately from their physical return: a package is back only when it is scanned in, and returned only when the merchant handover is scanned."
        actions={
          <>
            {canHandover && <StartHandover merchants={merchants} employees={employees} self={mine ? { id: actor.id, name: actor.name } : undefined} />}
            {canCheckIn && <StartCheckIn drivers={drivers} />}
          </>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard index={0} label="Needs decision" value={reviewCount} icon={CircleHelp} tone={reviewCount ? "warning" : "neutral"} hint={`Cancellation requests · ${MAX_FAILED_ATTEMPTS}+ failed attempts`} />
        <StatCard index={1} label="Still with drivers" value={withDriver} icon={Truck} tone={withDriver ? "danger" : "neutral"} hint="Cancelled, not scanned back" />
        <StatCard index={2} label="Held at warehouse" value={c(["RECEIVED_AT_WAREHOUSE", "READY_FOR_MERCHANT"])} icon={Warehouse} tone="primary" />
        <StatCard index={3} label="Missing returns" value={missing} icon={TriangleAlert} tone={missing ? "danger" : "neutral"} />
        <StatCard index={4} label="Returned to merchants" value={c(["RETURNED_TO_MERCHANT", "CLOSED"])} icon={Store} tone="success" />
      </div>

      {(openCheckIns.length > 0 || openHandovers.length > 0) && (
        <section className="mb-5">
          <h2 className="mb-2 text-[14px] font-semibold">In progress</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {openCheckIns.map((b) => <BatchCard key={b.id} batch={b} href={`/returns/receive/${b.id}`} title={`Check-in · ${b.assignee?.name ?? "driver"}`} subtitle={`${b.expected} expected back`} />)}
            {openHandovers.map((b) => <BatchCard key={b.id} batch={b} href={`/returns/handover/${b.id}`} title={`Handover · ${b.merchant?.name ?? "merchant"}`} subtitle={`By ${b.assignee?.name ?? "—"}`} />)}
          </div>
        </section>
      )}

      <LinkTabs items={tabs} id="returns-tabs" />
      <div className="mt-4">
        {view === "requests" && (
          <>
            <p className="mb-3 text-[12.5px] text-muted">Driver cancellation requests wait for an operations decision on the order page. Orders with {MAX_FAILED_ATTEMPTS} or more failed attempts also need a decision: cancel and return, or keep trying.</p>
            <OrderTable rows={list.rows} total={list.total} page={page} pageSize={20} basePath="/returns" searchParams={params} columns={["tracking", "customer", "merchant", "cod", "status", "custody", "driver"]} empty={<EmptyState icon={CircleHelp} title="Nothing waiting for a decision" />} />
          </>
        )}
        {view === "returns" && (
          <>
            <div className="mb-3 flex gap-2">
              <FilterSelect param="stage" label="Stage" allLabel="All open" options={Object.entries(RETURN_STAGE).filter(([k]) => k !== "NONE").map(([v, m]) => ({ value: v, label: m.label }))} />
            </div>
            <OrderTable rows={list.rows} total={list.total} page={page} pageSize={20} basePath="/returns" searchParams={params} columns={["tracking", "customer", "merchant", "cod", "returnStage", "custody", "driver"]} empty={<EmptyState icon={Undo2} title="No returns in this stage" />} />
          </>
        )}
        {view === "checkins" && <BatchTable rows={history} hrefBase="/returns/receive" searchParams={params} showMerchant={false} assigneeHeader="Driver" />}
        {view === "handovers" && <BatchTable rows={history} hrefBase="/returns/handover" searchParams={params} assigneeHeader="Handed over by" />}
      </div>
    </PageBody>
  );
}
