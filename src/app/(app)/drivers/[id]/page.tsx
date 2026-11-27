import Link from "next/link";
import { notFound } from "next/navigation";
import { Banknote, CircleCheck, ClipboardList, Gauge, PackageCheck, Truck, Undo2 } from "lucide-react";
import { tryNormalizePhone } from "@/domain/phone";
import { waLink } from "@/domain/whatsapp";
import { WhatsAppButton } from "@/components/app/whatsapp";
import { requirePermission } from "@/server/auth/guard";
import { listDrivers } from "@/server/modules/drivers/queries";
import { listOrders, type OrderRow } from "@/server/modules/orders/queries";
import { driverStageCounts, filterWhere, withStages, type DriverFilter } from "@/server/modules/drivers/assignments";
import { DRIVER_STAGE_LABEL, DRIVER_STAGES, type DriverStage } from "@/domain/state/driver-stage";
import { DataTable, type Column } from "@/components/app/data-table";
import { DriverStageBadge, OrderStatusBadge } from "@/components/app/status";
import { LinkTabs } from "@/components/ui/tabs";
import { LiveRefresh } from "@/components/app/live-refresh";
import { formatDateTime, formatPercent, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { DefinitionList, EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { CurrencyDisplay, MoneyStack } from "@/components/app/currency";
import { hasPermission } from "@/domain/permissions";
import { listSettlements } from "@/server/modules/finance/queries";
import { humanize, SETTLEMENT_TONE } from "@/lib/labels";

export const metadata = { title: "Driver" };

type Row = OrderRow & { stage: DriverStage | null };
const orderColumns: Column<Row>[] = [
  { key: "tracking", header: "Tracking", mobile: "title", cell: (o) => <Link href={`/orders/${o.id}`} className="whitespace-nowrap font-mono text-[12.5px] font-medium hover:text-primary">{o.trackingCode}</Link> },
  { key: "customer", header: "Customer", mobile: "subtitle", cell: (o) => <span className="font-medium">{o.customerName}</span> },
  { key: "zone", header: "Area", mobile: "meta", cell: (o) => o.zone.name },
  { key: "cod", header: "COD", align: "end", mobile: "meta", cell: (o) => <CurrencyDisplay amount={o.codAmount} currency={o.currency} className="font-medium" /> },
  { key: "stage", header: "With the driver", mobile: "badge", cell: (o) => <DriverStageBadge stage={o.stage} /> },
  { key: "status", header: "Order status", cell: (o) => <OrderStatusBadge status={o.status} /> },
];
const FILTERS: DriverFilter[] = ["CURRENT", ...DRIVER_STAGES, "ALL"];
const FILTER_LABEL = (f: DriverFilter) => (f === "CURRENT" ? "Current" : f === "ALL" ? "All orders" : DRIVER_STAGE_LABEL[f]);

export default async function DriverPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("drivers.view");
  const { id } = await params;
  const qs = await searchParams;
  const driver = (await listDrivers(actor)).find((d) => d.id === id);
  if (!driver) notFound();
  const page = parsePage(sp(qs, "page"));
  const raw = sp(qs, "view")?.toUpperCase();
  const filter: DriverFilter = (FILTERS as string[]).includes(raw ?? "") ? (raw as DriverFilter) : "CURRENT";
  const [{ rows: list, total }, counts, settlements] = await Promise.all([
    listOrders(actor, { page, pageSize: 20, extraWhere: filterWhere(filter, id) }),
    driverStageCounts(actor, id),
    hasPermission(actor.role, "accounting.view") ? listSettlements({ driverId: id, take: 15 }) : Promise.resolve(null),
  ]);
  const rows = await withStages(list, id);
  const tabs = FILTERS.map((f) => ({ href: f === "CURRENT" ? `/drivers/${id}` : `/drivers/${id}?view=${f.toLowerCase()}`, label: FILTER_LABEL(f), active: f === filter, count: counts[f] }));
  const tab = (f: DriverStage) => `/drivers/${id}?view=${f.toLowerCase()}`;

  return (
    <PageBody>
      <LiveRefresh />
      <PageHeader
        title={driver.name}
        description={`${driver.driverProfile?.vehicle ?? "Vehicle not set"} · ${driver.driverProfile?.plateNumber ?? "no plate"}`}
        actions={<WhatsAppButton targets={driver.phone && waLink(driver.phone) ? [{ label: "Chat", href: waLink(driver.phone)!, template: "driverChat" }] : []} entity={{ type: "User", id: driver.id }} />}
      />
      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard index={0} label={DRIVER_STAGE_LABEL.ASSIGNED} value={counts.ASSIGNED} icon={ClipboardList} tone="warning" hint="Waiting for the loading scan" href={tab("ASSIGNED")} />
        <StatCard index={1} label={DRIVER_STAGE_LABEL.RECEIVED} value={counts.RECEIVED} icon={PackageCheck} tone="info" hint="Loaded, run still open" href={tab("RECEIVED")} />
        <StatCard index={2} label={DRIVER_STAGE_LABEL.OUT_FOR_DELIVERY} value={counts.OUT_FOR_DELIVERY} icon={Truck} tone="primary" hint="Run closed, or attempted" href={tab("OUT_FOR_DELIVERY")} />
        <StatCard index={3} label={DRIVER_STAGE_LABEL.RETURNING} value={counts.RETURNING} icon={Undo2} tone="danger" hint="Cancelled, still with the driver" href={tab("RETURNING")} />
      </div>
      <div className={`mb-4 grid grid-cols-2 gap-3 ${driver.codHeld ? "lg:grid-cols-3" : "lg:grid-cols-2"}`}>
        <StatCard index={4} label="Delivered (30 days)" value={driver.delivered30} icon={CircleCheck} tone="success" />
        <StatCard index={5} label="Success rate" value={(driver.rate ?? 0) * 100} format="percent" icon={Gauge} tone="info" hint={formatPercent(driver.rate) === "—" ? "No outcomes yet" : `${driver.cancelled30} cancelled`} />
        {driver.codHeld && <StatCard index={6} label="COD held" icon={Banknote} tone="warning" display={<MoneyStack totals={driver.codHeld} className="text-[18px]" />} hint="Collected, not yet settled" />}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <h2 className="mb-1 text-[14px] font-semibold">Assigned orders</h2>
          <LinkTabs items={tabs} id="driver-orders" />
          <DataTable rows={rows} columns={orderColumns} rowKey={(o) => o.id} rowHref={(o) => `/orders/${o.id}`} basePath={`/drivers/${id}`} searchParams={qs} total={total} page={page} pageSize={20} empty={<EmptyState title={filter === "CURRENT" ? "Nothing assigned or with this driver right now" : `No orders: ${FILTER_LABEL(filter).toLowerCase()}`} />} />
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
