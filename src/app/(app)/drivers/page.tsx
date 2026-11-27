import Link from "next/link";
import { Bike, ClipboardList, PackageCheck, Truck, Undo2 } from "lucide-react";
import { tryNormalizePhone } from "@/domain/phone";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { listDrivers, type DriverRow } from "@/server/modules/drivers/queries";
import { workloadByDriver } from "@/server/modules/drivers/assignments";
import { DRIVER_STAGE_HINT, DRIVER_STAGE_LABEL } from "@/domain/state/driver-stage";
import { StatCard } from "@/components/app/stat-card";
import { LiveRefresh } from "@/components/app/live-refresh";
import { formatPercent, initials, type SearchParams } from "@/lib/utils";
import { Badge } from "@/components/ui/primitives";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { MoneyStack } from "@/components/app/currency";

export const metadata = { title: "Drivers" };

type Row = DriverRow & { work: { ASSIGNED: number; RECEIVED: number; OUT_FOR_DELIVERY: number; RETURNING: number } };
const n = (v: number) => <span className={v ? "tabular font-medium" : "tabular text-subtle"}>{v}</span>;

const columns: Column<Row>[] = [
  {
    key: "name",
    header: "Driver",
    mobile: "title",
    cell: (d) => (
      <div className="flex items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#d1fae5] to-[#a7f3d0] text-[11.5px] font-semibold text-[#065f46] dark:from-[#064e3b] dark:to-[#065f46] dark:text-[#a7f3d0]">{initials(d.name)}</span>
        <div>
          <Link href={`/drivers/${d.id}`} className="font-medium hover:text-primary">{d.name}</Link>
          <div className="text-[12px] text-muted">{d.driverProfile?.vehicle ?? "—"} · {d.driverProfile?.homeZone?.name ?? "No home area"}</div>
        </div>
      </div>
    ),
  },
  { key: "phone", header: "Phone", mobile: "subtitle", cell: (d) => <span className="whitespace-nowrap text-muted">{d.phone ? (tryNormalizePhone(d.phone)?.display ?? d.phone) : "—"}</span> },
  { key: "assigned", header: <span title={DRIVER_STAGE_HINT.ASSIGNED}>Assigned</span>, align: "end", mobile: "meta", cell: (d) => n(d.work.ASSIGNED) },
  { key: "received", header: <span title={DRIVER_STAGE_HINT.RECEIVED}>Received</span>, align: "end", mobile: "meta", cell: (d) => n(d.work.RECEIVED) },
  { key: "out", header: <span title={DRIVER_STAGE_HINT.OUT_FOR_DELIVERY}>Out for delivery</span>, align: "end", mobile: "meta", cell: (d) => n(d.work.OUT_FOR_DELIVERY) },
  { key: "returning", header: <span title={DRIVER_STAGE_HINT.RETURNING}>Returning</span>, align: "end", cell: (d) => n(d.work.RETURNING) },
  { key: "delivered", header: "Delivered (30d)", align: "end", mobile: "meta", cell: (d) => <span className="tabular">{d.delivered30}</span> },
  { key: "rate", header: "Success", align: "end", cell: (d) => <span className="tabular">{formatPercent(d.rate, 0)}</span> },
  { key: "cod", header: "COD held (unreconciled)", align: "end", cell: (d) => (d.codHeld ? <MoneyStack totals={d.codHeld} className="items-end" /> : null) },
  { key: "status", header: "Status", mobile: "badge", cell: (d) => <Badge tone={d.isActive ? "success" : "neutral"}>{d.isActive ? "active" : "inactive"}</Badge> },
];

export default async function DriversPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("drivers.view");
  const params = await searchParams;
  const list = await listDrivers(actor);
  const work = await workloadByDriver(actor, list.map((d) => d.id));
  const drivers: Row[] = list.map((d) => ({ ...d, work: work.get(d.id)! }));
  const total = (k: keyof Row["work"]) => drivers.reduce((s, d) => s + d.work[k], 0);
  // Cash held is shown to finance roles only; the query does not even run for others.
  const canFinance = hasPermission(actor.role, "accounting.view");
  return (
    <PageBody>
      <LiveRefresh />
      <PageHeader title="Drivers" description={`Orders assigned to each driver and where they stand, recent performance${canFinance ? " and cash held" : ""}. Driver accounts are managed under Employees.`} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard index={0} label={DRIVER_STAGE_LABEL.ASSIGNED} value={total("ASSIGNED")} icon={ClipboardList} tone="warning" hint="Waiting for the loading scan" />
        <StatCard index={1} label={DRIVER_STAGE_LABEL.RECEIVED} value={total("RECEIVED")} icon={PackageCheck} tone="info" hint="Loaded, run still open" />
        <StatCard index={2} label={DRIVER_STAGE_LABEL.OUT_FOR_DELIVERY} value={total("OUT_FOR_DELIVERY")} icon={Truck} tone="primary" hint="Run closed, or attempted" />
        <StatCard index={3} label={DRIVER_STAGE_LABEL.RETURNING} value={total("RETURNING")} icon={Undo2} tone="danger" hint="Cancelled, still with the driver" />
      </div>
      <DataTable rows={drivers} columns={canFinance ? columns : columns.filter((c) => c.key !== "cod")} rowKey={(d) => d.id} rowHref={(d) => `/drivers/${d.id}`} basePath="/drivers" searchParams={params} empty={<EmptyState icon={Bike} title="No drivers yet" />} />
    </PageBody>
  );
}
