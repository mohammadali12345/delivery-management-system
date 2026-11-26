import Link from "next/link";
import { Bike } from "lucide-react";
import { tryNormalizePhone } from "@/domain/phone";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { listDrivers, type DriverRow } from "@/server/modules/drivers/queries";
import { formatPercent, initials, type SearchParams } from "@/lib/utils";
import { Badge } from "@/components/ui/primitives";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { MoneyStack } from "@/components/app/currency";

export const metadata = { title: "Drivers" };

const columns: Column<DriverRow>[] = [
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
  { key: "load", header: "Carrying now", align: "end", mobile: "meta", cell: (d) => <span className="tabular font-medium">{d.activeLoad}</span> },
  { key: "delivered", header: "Delivered (30d)", align: "end", mobile: "meta", cell: (d) => <span className="tabular">{d.delivered30}</span> },
  { key: "rate", header: "Success", align: "end", cell: (d) => <span className="tabular">{formatPercent(d.rate, 0)}</span> },
  { key: "cod", header: "COD held (unreconciled)", align: "end", cell: (d) => (d.codHeld ? <MoneyStack totals={d.codHeld} className="items-end" /> : null) },
  { key: "status", header: "Status", mobile: "badge", cell: (d) => <Badge tone={d.isActive ? "success" : "neutral"}>{d.isActive ? "active" : "inactive"}</Badge> },
];

export default async function DriversPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("drivers.view");
  const params = await searchParams;
  const drivers = await listDrivers(actor);
  // Cash held is shown to finance roles only; the query does not even run for others.
  const canFinance = hasPermission(actor.role, "accounting.view");
  return (
    <PageBody>
      <PageHeader title="Drivers" description={`Current load, recent performance${canFinance ? " and cash held" : ""}. Driver accounts are managed under Employees.`} />
      <DataTable rows={drivers} columns={canFinance ? columns : columns.filter((c) => c.key !== "cod")} rowKey={(d) => d.id} rowHref={(d) => `/drivers/${d.id}`} basePath="/drivers" searchParams={params} empty={<EmptyState icon={Bike} title="No drivers yet" />} />
    </PageBody>
  );
}
