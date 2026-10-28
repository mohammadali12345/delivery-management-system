import { notFound } from "next/navigation";
import { Banknote, CircleCheck, Gauge, Truck } from "lucide-react";
import { tryNormalizePhone } from "@/domain/phone";
import { requirePermission } from "@/server/auth/guard";
import { listDrivers } from "@/server/modules/drivers/queries";
import { listOrders } from "@/server/modules/orders/queries";
import { formatPercent, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { Card, CardHeader } from "@/components/ui/primitives";
import { DefinitionList, EmptyState, PageBody, PageHeader, PhaseBadge } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { MoneyStack } from "@/components/app/currency";
import { OrderTable } from "@/components/app/order-table";

export const metadata = { title: "Driver" };

export default async function DriverPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("drivers.view");
  const { id } = await params;
  const qs = await searchParams;
  const driver = (await listDrivers()).find((d) => d.id === id);
  if (!driver) notFound();
  const page = parsePage(sp(qs, "page"));
  const { rows, total } = await listOrders(actor, { page, pageSize: 15, extraWhere: { driverId: id } });

  return (
    <PageBody>
      <PageHeader title={driver.name} description={`${driver.driverProfile?.vehicle ?? "Vehicle not set"} · ${driver.driverProfile?.plateNumber ?? "no plate"}`} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard index={0} label="Carrying now" value={driver.activeLoad} icon={Truck} tone="primary" />
        <StatCard index={1} label="Delivered (30 days)" value={driver.delivered30} icon={CircleCheck} tone="success" />
        <StatCard index={2} label="Success rate" value={(driver.rate ?? 0) * 100} format="percent" icon={Gauge} tone="info" hint={formatPercent(driver.rate) === "—" ? "No outcomes yet" : `${driver.cancelled30} cancelled`} />
        <StatCard index={3} label="COD held" icon={Banknote} tone="warning" display={<MoneyStack totals={driver.codHeld} className="text-[18px]" />} hint="Unreconciled — settlements in Phase 5" />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <h2 className="mb-2 text-[14px] font-semibold">Assigned orders</h2>
          <OrderTable rows={rows} total={total} page={page} pageSize={15} basePath={`/drivers/${id}`} searchParams={qs} columns={["tracking", "customer", "merchant", "cod", "status", "created"]} empty={<EmptyState title="No orders assigned yet" />} />
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Profile" />
            <div className="p-4">
              <DefinitionList
                className="sm:grid-cols-1"
                items={[
                  { label: "Phone", value: driver.phone ? (tryNormalizePhone(driver.phone)?.display ?? driver.phone) : null },
                  { label: "Sign-in email", value: driver.email },
                  { label: "Home area", value: driver.driverProfile?.homeZone?.name },
                  { label: "Status", value: driver.isActive ? "Active" : "Inactive" },
                ]}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Settlement history" action={<PhaseBadge phase={5} />} />
            <p className="px-4 py-4 text-[12.5px] text-muted">End-of-shift cash settlements, shortages and overages will be listed here.</p>
          </Card>
        </div>
      </div>
    </PageBody>
  );
}
