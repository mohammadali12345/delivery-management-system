import Link from "next/link";
import { notFound } from "next/navigation";
import { Banknote, CircleCheck, Gauge, Truck } from "lucide-react";
import { tryNormalizePhone } from "@/domain/phone";
import { waLink } from "@/domain/whatsapp";
import { WhatsAppButton } from "@/components/app/whatsapp";
import { requirePermission } from "@/server/auth/guard";
import { listDrivers } from "@/server/modules/drivers/queries";
import { listOrders } from "@/server/modules/orders/queries";
import { formatDateTime, formatPercent, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { DefinitionList, EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { CurrencyDisplay, MoneyStack } from "@/components/app/currency";
import { hasPermission } from "@/domain/permissions";
import { listSettlements } from "@/server/modules/finance/queries";
import { humanize, SETTLEMENT_TONE } from "@/lib/labels";
import { OrderTable } from "@/components/app/order-table";

export const metadata = { title: "Driver" };

export default async function DriverPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("drivers.view");
  const { id } = await params;
  const qs = await searchParams;
  const driver = (await listDrivers(actor)).find((d) => d.id === id);
  if (!driver) notFound();
  const page = parsePage(sp(qs, "page"));
  const [{ rows, total }, settlements] = await Promise.all([
    listOrders(actor, { page, pageSize: 15, extraWhere: { driverId: id } }),
    hasPermission(actor.role, "accounting.view") ? listSettlements({ driverId: id, take: 15 }) : Promise.resolve(null),
  ]);

  return (
    <PageBody>
      <PageHeader
        title={driver.name}
        description={`${driver.driverProfile?.vehicle ?? "Vehicle not set"} · ${driver.driverProfile?.plateNumber ?? "no plate"}`}
        actions={<WhatsAppButton targets={driver.phone && waLink(driver.phone) ? [{ label: "Chat", href: waLink(driver.phone)!, template: "driverChat" }] : []} entity={{ type: "User", id: driver.id }} />}
      />
      <div className={`mb-4 grid grid-cols-2 gap-3 ${driver.codHeld ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        <StatCard index={0} label="Carrying now" value={driver.activeLoad} icon={Truck} tone="primary" />
        <StatCard index={1} label="Delivered (30 days)" value={driver.delivered30} icon={CircleCheck} tone="success" />
        <StatCard index={2} label="Success rate" value={(driver.rate ?? 0) * 100} format="percent" icon={Gauge} tone="info" hint={formatPercent(driver.rate) === "—" ? "No outcomes yet" : `${driver.cancelled30} cancelled`} />
        {driver.codHeld && <StatCard index={3} label="COD held" icon={Banknote} tone="warning" display={<MoneyStack totals={driver.codHeld} className="text-[18px]" />} hint="Collected, not yet settled" />}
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
          {settlements && (
            <Card className="overflow-hidden">
              <CardHeader title="Settlement history" description="Cash handed over, with any difference" />
              {settlements.length ? (
                <ul className="divide-y divide-border">
                  {settlements.map((st) => (
                    <li key={st.id} className="px-4 py-2.5 text-[13px]">
                      <div className="flex items-center justify-between gap-2">
                        <Link href={`/accounting/settlements/${st.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{st.code}</Link>
                        <Badge tone={SETTLEMENT_TONE[st.status]}>{humanize(st.status)}</Badge>
                      </div>
                      <div className="mt-0.5 flex justify-between text-[12px] text-muted">
                        <span>{formatDateTime(st.confirmedAt ?? st.createdAt)}</span>
                        <span>
                          <CurrencyDisplay amount={st.receivedAmount ?? st.expectedAmount} currency={st.currency} />
                          {st.difference && !st.difference.isZero() ? <span className="ms-1 text-danger-fg">({st.difference.toFixed(2)})</span> : null}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-4 text-[12.5px] text-muted">No settlements yet.</p>
              )}
            </Card>
          )}
        </div>
      </div>
    </PageBody>
  );
}
