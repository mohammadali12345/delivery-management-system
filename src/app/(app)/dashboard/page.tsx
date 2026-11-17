import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  CircleCheck,
  ClipboardList,
  Clock,
  Gauge,
  HandCoins,
  Package,
  Plus,
  Scale,
  Truck,
  TriangleAlert,
  Undo2,
  Warehouse,
  XCircle,
} from "lucide-react";
import type { OrderStatus } from "@/generated/prisma/enums";
import { hasPermission, type Permission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import {
  dailySeries,
  dashboardData,
  driverPerformance,
  merchantActivity,
  parseRange,
  recentActivity,
  recentOrders,
} from "@/server/modules/dashboard/queries";
import { formatDate, formatPercent, formatRelative, sp, type SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/primitives";
import { DemoDataBadge, EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { DateRangeFilter } from "@/components/app/table-client";
import { DeliveryTrendChart, DonutChart } from "@/components/app/charts";
import { MoneyStack, CurrencyDisplay } from "@/components/app/currency";
import { ORDER_STATUS, OrderStatusBadge } from "@/components/app/status";
import { ActivityTimeline } from "@/components/app/timeline";

export const metadata = { title: "Dashboard" };

/** A link when the viewer may open the target, plain text otherwise. */
function MaybeLink({ href, className, children }: { href?: string; className?: string; children: React.ReactNode }) {
  return href ? <Link href={href} className={className}>{children}</Link> : <span className={className?.replace("hover:underline", "").replace("hover:bg-surface-2", "")}>{children}</span>;
}

const STATUS_COLORS: Partial<Record<OrderStatus, string>> = {
  REGISTERED: "var(--chart-3)",
  PICKED_UP: "var(--chart-5)",
  IN_WAREHOUSE: "var(--chart-1)",
  OUT_FOR_DELIVERY: "#8b5cf6",
  ATTEMPTED: "#f59e0b",
  POSTPONED: "#fbbf24",
  DELIVERED: "var(--chart-2)",
  CANCELLED: "var(--chart-4)",
  LOST: "#ef4444",
};

const RANGE_LABEL = { today: "today", "7d": "last 7 days", "30d": "last 30 days", "90d": "last 90 days" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Beirut" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("dashboard.view");
  const params = await searchParams;
  const range = parseRange(sp(params, "range"));

  const data = await dashboardData(range);
  const [series, drivers, merchants, activity, recent, hasDemo] = await Promise.all([
    dailySeries(range === "today" ? new Date(data.from.getTime() - 6 * 86400000) : data.from),
    driverPerformance(data.from),
    merchantActivity(data.from),
    recentActivity(8),
    recentOrders(6),
    db.order.count({ where: { isDemo: true }, take: 1 }),
  ]);
  const k = data.kpis;
  const canSeeOrders = hasPermission(actor.role, "orders.view.all");
  const canSeeInventory = hasPermission(actor.role, "warehouse.view");
  // Only link to pages this role may open.
  const to = (perm: Permission, href: string) => (hasPermission(actor.role, perm) ? href : undefined);

  const donut = data.statusDistribution
    .filter((s) => STATUS_COLORS[s.status])
    .sort((a, b) => b.count - a.count)
    .map((s) => ({ name: ORDER_STATUS[s.status].label, value: s.count, color: STATUS_COLORS[s.status]! }));

  const attention = [
    { n: data.attention.missing, label: "Packages marked missing", hint: "Custody broken at a handover", href: to("orders.view.all", "/orders?custody=MISSING"), tone: "danger" },
    { n: data.attention.heldReturns, label: "Cancelled, still with driver > 24h", hint: "Return not yet scanned at warehouse", href: to("returns.view", "/returns"), tone: "warning" },
    { n: data.attention.staleWarehouse, label: "In warehouse more than 3 days", hint: "Waiting for dispatch", href: to("warehouse.view", "/warehouse/inventory?view=awaiting&age=3"), tone: "warning" },
    { n: data.attention.pendingValidation, label: "Merchant orders awaiting validation", hint: "Created from the merchant portal", href: to("orders.view.all", "/orders?status=PENDING_VALIDATION"), tone: "info" },
    { n: data.attention.cancelRequests, label: "Cancellation requests from drivers", hint: "Waiting for an operations decision", href: to("returns.view", "/returns"), tone: "warning" },
    { n: data.attention.repeatedFailures, label: "3 or more failed attempts", hint: "Cancel and return, or keep trying", href: to("returns.view", "/returns"), tone: "warning" },
    { n: data.attention.discrepancies, label: "COD collected differs from the order", hint: "Review with the merchant", href: to("accounting.view", "/accounting/adjustments"), tone: "danger" },
  ].filter((a): a is typeof a & { href: string } => a.n > 0 && !!a.href);

  return (
    <PageBody>
      <PageHeader
        title={`${greeting()}, ${actor.name.split(" ")[0]}`}
        description={`Operations overview · ${formatDate(new Date())} · trends for the ${RANGE_LABEL[range]}`}
        meta={hasDemo > 0 ? <DemoDataBadge /> : undefined}
        actions={
          <>
            <DateRangeFilter />
            {hasPermission(actor.role, "orders.create") && (
              <Button asChild>
                <Link href="/orders/new">
                  <Plus /> New order
                </Link>
              </Button>
            )}
          </>
        }
      />

      <section aria-label="Key figures" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard index={0} label="Total orders" value={k.total} icon={Package} tone="primary" hint={`${k.createdInRange.toLocaleString()} created ${RANGE_LABEL[range]}`} href={canSeeOrders ? "/orders" : undefined} />
        <StatCard index={1} label="Pending pickup" value={k.pendingPickup} icon={Clock} tone="warning" hint={`${k.inTransit} in transit to warehouse`} href={canSeeOrders ? "/orders?status=REGISTERED" : undefined} />
        <StatCard index={2} label="In warehouse" value={k.inWarehouse} icon={Warehouse} tone="info" hint="Verified, awaiting dispatch" href={canSeeInventory ? "/warehouse/inventory?view=awaiting" : undefined} />
        <StatCard index={3} label="Assigned, not loaded" value={k.assignedNotLoaded} icon={ClipboardList} tone="warning" hint="In open dispatch runs" href={to("dispatch.view", "/dispatch?view=assigned")} />
        <StatCard index={4} label="Out for delivery" value={k.outForDelivery} icon={Truck} tone="primary" hint="Incl. attempted & postponed" href={canSeeOrders ? "/orders?status=OUT_FOR_DELIVERY" : undefined} />
        <StatCard index={5} label="Delivered today" value={k.deliveredToday} icon={CircleCheck} tone="success" hint={`${k.deliveredInRange.toLocaleString()} ${RANGE_LABEL[range]}`} />
        <StatCard index={6} label="Not delivered today" value={k.failedToday + k.cancelledToday} icon={XCircle} tone="danger" hint={`${k.failedToday} failed / postponed · ${k.cancelledToday} cancelled`} />
        <StatCard index={7} label="Pending returns" value={k.pendingReturns} icon={Undo2} tone="warning" hint="Not yet back with merchant" href={to("returns.view", "/returns")} />
        <StatCard index={8} label="Missing packages" value={k.missing} icon={TriangleAlert} tone={k.missing ? "danger" : "neutral"} hint="Custody broken at a handover" href={canSeeInventory ? "/warehouse/inventory?view=missing" : undefined} />
        <StatCard index={9} label="Delivery success" value={k.successRate === null ? 0 : k.successRate * 100} format="percent" icon={Gauge} tone="success" hint={`Delivered ÷ (delivered + cancelled), ${RANGE_LABEL[range]}`} />
      </section>

      {hasPermission(actor.role, "accounting.view") && (
      <section aria-label="Money" className="mt-3 grid gap-3 md:grid-cols-3">
        <StatCard index={10} label="Eligible for advance" icon={HandCoins} tone="neutral" display={<MoneyStack totals={data.eligibleAdvance} className="text-[20px]" />} hint="COD − fees of verified orders, before offsets" href="/accounting/advances" />
        <StatCard index={11} label="Owed to merchants" icon={Scale} tone="neutral" display={data.owedToMerchants.length ? <MoneyStack totals={data.owedToMerchants} className="text-[20px]" /> : "—"} hint="Approved advances not yet paid (ledger)" href="/accounting" />
        <StatCard index={12} label="Cash with drivers" icon={Banknote} tone="neutral" display={<MoneyStack totals={data.codHeld} className="text-[20px]" />} hint="Collected on delivery, not yet settled" href="/accounting/settlements" />
      </section>
      )}

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Delivery performance"
            description="Orders created, delivered and cancelled per day (Beirut time)"
            action={
              <div className="hidden items-center gap-3 text-[12px] text-muted sm:flex">
                {[["Created", "var(--chart-1)"], ["Delivered", "var(--chart-2)"], ["Cancelled", "var(--chart-4)"]].map(([l, c]) => (
                  <span key={l} className="inline-flex items-center gap-1.5">
                    <span className="size-2 rounded-full" style={{ background: c }} />
                    {l}
                  </span>
                ))}
              </div>
            }
          />
          <div className="px-2 pb-3 pt-4 sm:px-4">
            {series.some((s) => s.created + s.delivered + s.cancelled > 0) ? (
              <DeliveryTrendChart data={series} />
            ) : (
              <EmptyState compact title="No activity in this period" description="Orders will appear here as they are registered and delivered." />
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Order status" description="All orders by lifecycle status" />
          <div className="p-4">
            {donut.length ? (
              <>
                <DonutChart data={donut} total={k.total} label="orders" />
                <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2">
                  {donut.slice(0, 8).map((d) => (
                    <li key={d.name} className="flex items-center gap-2 text-[12.5px]">
                      <span className="size-2 shrink-0 rounded-full" style={{ background: d.color }} />
                      <span className="truncate text-muted">{d.name}</span>
                      <span className="tabular ms-auto font-medium">{d.value.toLocaleString()}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <EmptyState compact title="No orders yet" />
            )}
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="size-4 text-warning" /> Attention required
              </span>
            }
            description="Exceptions that need a person to act"
          />
          {attention.length ? (
            <ul className="divide-y divide-border">
              {attention.map((a) => (
                <li key={a.label}>
                  <Link href={a.href} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2">
                    <span
                      className={
                        a.tone === "danger"
                          ? "tabular grid h-7 min-w-7 place-items-center rounded-md bg-danger-soft px-1.5 text-[13px] font-semibold text-danger-fg"
                          : a.tone === "info"
                            ? "tabular grid h-7 min-w-7 place-items-center rounded-md bg-info-soft px-1.5 text-[13px] font-semibold text-info-fg"
                            : "tabular grid h-7 min-w-7 place-items-center rounded-md bg-warning-soft px-1.5 text-[13px] font-semibold text-warning-fg"
                      }
                    >
                      {a.n}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">{a.label}</span>
                      <span className="block truncate text-[12px] text-muted">{a.hint}</span>
                    </span>
                    <ArrowRight className="size-4 text-subtle transition-transform group-hover:translate-x-0.5 rtl-flip" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact icon={CircleCheck} title="All clear" description="No exceptions right now." />
          )}
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader
            title="Recent orders"
            action={
              canSeeOrders && (
                <Button asChild variant="ghost" size="sm">
                  <Link href="/orders">
                    View all <ArrowRight className="rtl-flip" />
                  </Link>
                </Button>
              )
            }
          />
          {recent.length ? (
            <ul className="divide-y divide-border">
              {recent.map((o) => (
                <li key={o.id}>
                  <MaybeLink href={to("orders.view.all", `/orders/${o.id}`)} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-2">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-[12.5px] font-medium">{o.trackingCode}</span>
                        <span className="truncate text-[13px] text-muted">· {o.customerName}</span>
                      </span>
                      <span className="block truncate text-[12px] text-subtle">
                        {o.merchant.name} → {o.zone.name} · {formatRelative(o.createdAt)}
                      </span>
                    </span>
                    <CurrencyDisplay amount={o.codAmount} currency={o.currency} className="hidden text-[13px] font-medium sm:inline" />
                    <OrderStatusBadge status={o.status} />
                  </MaybeLink>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact title="No orders yet" />
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader title="Driver performance" description={`Delivered and success rate, ${RANGE_LABEL[range]}`} />
          {drivers.length ? (
            <ul className="divide-y divide-border">
              {drivers.map((d) => (
                <li key={d.id} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-3 text-[13px]">
                    <MaybeLink href={to("drivers.view", `/drivers/${d.id}`)} className="truncate font-medium hover:underline">{d.name}</MaybeLink>
                    <span className="tabular shrink-0 text-muted">
                      <span className="font-medium text-fg">{d.delivered}</span> delivered · {formatPercent(d.rate, 0)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <div className="h-full rounded-full bg-success transition-[width] duration-700" style={{ width: `${(d.rate ?? 0) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact title="No deliveries in this period" />
          )}
        </Card>

        <Card>
          <CardHeader title="Merchant activity" description={`Orders registered, ${RANGE_LABEL[range]}`} />
          {merchants.length ? (
            <ul className="divide-y divide-border">
              {merchants.map((m) => {
                const max = merchants[0]!.orders;
                return (
                  <li key={m.id} className="px-4 py-2.5">
                    <div className="flex items-center justify-between gap-3 text-[13px]">
                      <MaybeLink href={to("merchants.view", `/merchants/${m.id}`)} className="flex min-w-0 items-center gap-2 hover:underline">
                        <span className="rounded bg-surface-3 px-1.5 py-px font-mono text-[10.5px] text-muted">{m.code}</span>
                        <span className="truncate font-medium">{m.name}</span>
                      </MaybeLink>
                      <span className="tabular shrink-0 font-medium">{m.orders}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <div className="h-full rounded-full bg-primary/80" style={{ width: `${(m.orders / max) * 100}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState compact title="No merchant activity in this period" />
          )}
        </Card>

        <Card className="lg:col-span-2 xl:col-span-1">
          <CardHeader title="Recent operational activity" description="Latest order events across the system" />
          <div className="p-4">
            {activity.length ? (
              <ActivityTimeline
                relative
                items={activity.map((e) => ({
                  id: e.id,
                  at: e.createdAt,
                  actor: e.actor?.name,
                  kind: e.type === "CREATED" ? "create" : e.dimension === "custody" ? "custody" : e.dimension === "finance" ? "finance" : "status",
                  title: (
                    <MaybeLink href={to("orders.view.all", `/orders/${e.order.id}`)} className="hover:underline">
                      <span className="font-mono text-[12px]">{e.order.trackingCode}</span> · {e.note ?? e.type.replaceAll("_", " ").toLowerCase()}
                    </MaybeLink>
                  ),
                  description: e.order.merchant.name,
                }))}
              />
            ) : (
              <EmptyState compact title="No activity yet" />
            )}
          </div>
        </Card>
      </div>
    </PageBody>
  );
}
