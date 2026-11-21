import Link from "next/link";
import { ArrowRight, CircleCheck, Clock, PackageOpen, Plus, Truck, Warehouse } from "lucide-react";
import { hasPermission, type Permission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { dashboardData } from "@/server/modules/dashboard/queries";
import { advanceSummary, codCollected, codSeries, driverBoard, parseGrain, parseV2Range, periodBounds, periodComparison, statusGroups, volumeSeries, type Grain, type Range } from "@/server/modules/dashboard/analytics";
import { postingEnabled } from "@/server/modules/finance/common";
import { sp, startOfBusinessDay, type SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CodChart, PerformanceChart, VolumeChart } from "@/components/v2/charts";
import { usdFirst } from "@/components/v2/format";
import { Delta, Money, Page, PageTitle, Panel, RoutePipeline, SegmentBar, StatStrip } from "@/components/v2/ui";
import { LinkTabs } from "@/components/v2/motion";
import { PersonChip } from "@/components/v2/shipment";

export const metadata = { title: "Dashboard (preview)" };

const RANGE_LABEL: Record<Range, string> = { "7d": "last 7 days", "30d": "last 30 days", "90d": "last 90 days" };
const PREV_LABEL: Record<Range, string> = { "7d": "previous 7 days", "30d": "previous 30 days", "90d": "previous 90 days" };

export default async function PreviewDashboard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("dashboard.view");
  const params = await searchParams;
  const range = parseV2Range(sp(params, "range"));
  const grain = parseGrain(sp(params, "grain"), range);
  const { from } = periodBounds(range);
  const canMoney = hasPermission(actor.role, "accounting.view");
  const to = (perm: Permission, href: string) => (hasPermission(actor.role, perm) ? href : undefined);

  const [d, series, groups, cmp, drivers, cod, codTotals, advances, receivedToday] = await Promise.all([
    dashboardData("today"),
    volumeSeries(from, grain),
    statusGroups(),
    periodComparison(range),
    driverBoard(from),
    canMoney ? codSeries(from, grain) : Promise.resolve([]),
    canMoney ? codCollected(from) : Promise.resolve([]),
    canMoney ? advanceSummary() : Promise.resolve([]),
    db.order.count({ where: { createdAt: { gte: startOfBusinessDay() }, status: { notIn: ["VOIDED", "REJECTED"] } } }),
  ]);
  const k = d.kpis;
  const q = (patch: Record<string, string | null>) => {
    const u = new URLSearchParams();
    const merged = { range, grain: sp(params, "grain") ?? null, ...patch };
    for (const [key, v] of Object.entries(merged)) if (v) u.set(key, v);
    const s = u.toString();
    return s ? `/preview?${s}` : "/preview";
  };
  const c = cmp.current;
  const p = cmp.previous;
  const live = groups.reduce((a, g) => a + g.count, 0);
  const groupColor: Record<string, string> = { pending: "var(--stage-1)", transit: "var(--stage-2)", warehouse: "var(--stage-3)", out: "var(--stage-4)", delivered: "var(--stage-5)", returns: "var(--status-serious)", missing: "var(--status-critical)" };
  const groupHref: Record<string, string | undefined> = {
    pending: to("orders.view.all", "/preview/orders?view=pending"),
    transit: to("orders.view.all", "/preview/orders?view=transit"),
    warehouse: to("orders.view.all", "/preview/orders?view=warehouse"),
    out: to("orders.view.all", "/preview/orders?view=out"),
    delivered: to("orders.view.all", "/preview/orders?view=delivered"),
    returns: to("orders.view.all", "/preview/orders?view=returns"),
    missing: to("orders.view.all", "/preview/orders?view=exceptions"),
  };
  const maxDriver = Math.max(1, ...drivers.map((x) => x.delivered + x.failed));
  const against = PREV_LABEL[range];

  return (
    <Page>
      <PageTitle
        eyebrow={new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        title="Operations"
        subtitle={<>{k.total.toLocaleString()} shipments on record · trends cover the {RANGE_LABEL[range]}</>}
        actions={
          <>
            <LinkTabs id="range" variant="pill" label="Period" items={(["7d", "30d", "90d"] as const).map((r) => ({ href: q({ range: r, grain: null }), label: r.toUpperCase(), active: range === r }))} />
            <LinkTabs id="grain" variant="pill" label="Group by" items={(["day", "week", "month"] as Grain[]).map((g) => ({ href: q({ grain: g }), label: g[0]!.toUpperCase() + g.slice(1), active: grain === g }))} />
            {hasPermission(actor.role, "orders.create") && (
              <Button asChild size="sm"><Link href="/orders/new"><Plus /> New order</Link></Button>
            )}
          </>
        }
      />

      <RoutePipeline
        stages={[
          { key: "pending", label: "Pending pickup", count: k.pendingPickup, hint: "Registered, still at the merchant", href: to("orders.view.all", "/preview/orders?view=pending"), icon: Clock },
          { key: "transit", label: "In transit", count: k.inTransit, hint: "With pickup employees", href: to("orders.view.all", "/preview/orders?view=transit"), icon: PackageOpen },
          { key: "warehouse", label: "In warehouse", count: k.inWarehouse, hint: `${k.assignedNotLoaded} assigned, not loaded`, href: to("warehouse.view", "/preview/warehouse"), icon: Warehouse },
          { key: "out", label: "Out for delivery", count: k.outForDelivery, hint: "With drivers, incl. retries", href: to("orders.view.all", "/preview/orders?view=out"), icon: Truck },
          { key: "delivered", label: "Delivered today", count: k.deliveredToday, hint: `${k.failedToday} failed or postponed today`, href: to("orders.view.all", "/preview/orders?view=delivered"), icon: CircleCheck },
        ]}
        exceptions={[
          { label: "Missing packages", count: d.attention.missing, href: to("orders.view.all", "/preview/orders?view=exceptions"), tone: "danger" },
          { label: "COD differences", count: d.attention.discrepancies, href: to("accounting.view", "/accounting/adjustments"), tone: "danger" },
          { label: "Returns not yet back", count: k.pendingReturns, href: to("returns.view", "/returns"), tone: "warning" },
          { label: "Cancellation requests", count: d.attention.cancelRequests, href: to("returns.view", "/returns"), tone: "warning" },
          { label: "3+ failed attempts", count: d.attention.repeatedFailures, href: to("returns.view", "/returns"), tone: "warning" },
          { label: "In warehouse > 3 days", count: d.attention.staleWarehouse, href: to("warehouse.view", "/warehouse/inventory?view=awaiting&age=3"), tone: "warning" },
        ]}
      />

      <StatStrip
        className="mt-5"
        stats={[
          { id: "m-received", label: "Received", value: c.received, spark: series.map((s) => s.received), delta: <Delta current={c.received} previous={p.received} against={against} />, hint: `${receivedToday} today` },
          { id: "m-delivered", label: "Delivered", value: c.delivered, spark: series.map((s) => s.delivered), sparkColor: "var(--primary)", delta: <Delta current={c.delivered} previous={p.delivered} against={against} /> },
          { id: "m-failed", label: "Failed attempts", value: c.failed, delta: <Delta current={c.failed} previous={p.failed} goodWhenUp={false} against={against} /> },
          {
            id: "m-rate",
            label: "Success rate",
            display: c.rate === null ? "—" : <>{(c.rate * 100).toFixed(1)}<span className="text-h3 font-medium text-subtle">%</span></>,
            delta: c.rate === null ? undefined : <Delta current={c.rate} previous={p.rate} format={(n) => `${Math.abs(n).toFixed(1)}%`} against={against} />,
            hint: c.rate === null ? "No completed deliveries" : undefined,
          },
        ]}
      />

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3 [&>*]:min-w-0">
        <Panel className="xl:col-span-2" title="Received and delivered" description={`Shipments per ${grain}, ${RANGE_LABEL[range]}`}>
          <VolumeChart data={series} grain={grain} />
        </Panel>
        <Panel title="Live shipments by state" description={`${live.toLocaleString()} shipments, voided excluded`}>
          <SegmentBar items={groups.map((g) => ({ key: g.key, label: g.label, count: g.count, color: groupColor[g.key]!, href: groupHref[g.key] }))} />
        </Panel>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3 [&>*]:min-w-0">
        <Panel
          className="xl:col-span-2"
          title="Drivers"
          description={`Completed in the ${RANGE_LABEL[range]}; packages and cash held right now`}
          action={to("drivers.view", "/drivers") && <Link href="/drivers" className="inline-flex items-center gap-1 text-meta font-medium text-muted hover:text-fg">All drivers <ArrowRight className="size-3.5 rtl-flip" /></Link>}
          bodyClassName="px-0 sm:px-0 pb-1 sm:pb-1"
        >
          {drivers.length === 0 ? (
            <p className="px-5 py-10 text-center text-body text-subtle">No driver activity in this period</p>
          ) : (
            <table className="w-full text-body">
              <thead>
                <tr className="wb-eyebrow">
                  <th className="px-4 pb-2 text-start font-semibold sm:px-5">Driver</th>
                  <th className="pb-2 text-start font-semibold">Delivered / failed</th>
                  <th className="hidden pb-2 text-end font-semibold sm:table-cell">Holding</th>
                  <th className="px-4 pb-2 text-end font-semibold sm:px-5">Cash held</th>
                </tr>
              </thead>
              <tbody>
                {drivers.map((x) => (
                  <tr key={x.id} className="border-t border-border">
                    <td className="max-w-[160px] px-4 py-2.5 font-medium sm:max-w-none sm:px-5">{to("drivers.view", `/drivers/${x.id}`) ? <Link href={`/drivers/${x.id}`} className="hover:text-primary"><PersonChip name={x.name} /></Link> : <PersonChip name={x.name} />}</td>
                    <td className="py-2.5 pe-3">
                      <div className="flex items-center gap-2.5">
                        <div className="hidden h-1.5 w-full max-w-[140px] gap-[2px] overflow-hidden rounded-full bg-surface-3 md:flex" title={`${x.delivered} delivered · ${x.failed} failed attempts`}>
                          {x.delivered > 0 && <span className="h-full" style={{ width: `${(x.delivered / maxDriver) * 100}%`, background: "var(--status-good)" }} />}
                          {x.failed > 0 && <span className="h-full" style={{ width: `${(x.failed / maxDriver) * 100}%`, background: "var(--status-critical)" }} />}
                        </div>
                        <span className="wb-num whitespace-nowrap text-muted"><span className="font-medium text-fg">{x.delivered}</span> / {x.failed}</span>
                      </div>
                    </td>
                    <td className="wb-num hidden py-2.5 text-end sm:table-cell">{x.holding}</td>
                    <td className="px-4 py-2.5 text-end sm:px-5">{x.cash.length ? usdFirst(x.cash).map((m) => <div key={m.currency}><Money amount={m.amount} currency={m.currency} size="sm" /></div>) : <span className="text-subtle">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Delivery outcomes" description={`Delivered and failed attempts per ${grain}`}>
          <PerformanceChart data={series} grain={grain} height={168} />
          <p className="mt-3 text-meta text-subtle">Success rate = delivered ÷ (delivered + cancelled)</p>
        </Panel>
      </div>

      {canMoney && (
        <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3 [&>*]:min-w-0">
          <Panel className="xl:col-span-2" title="COD collected" description={`Cash recorded by drivers on delivery, per ${grain}; one currency at a time`}>
            <CodChart data={cod} grain={grain} totals={codTotals} height={168} />
          </Panel>
          <Panel title="Cash position" description={postingEnabled() ? "From the ledger" : "Posting money is switched off: nothing is paid or posted yet"}>
            <dl className="divide-y divide-border text-body">
              {[
                { label: "Outstanding driver cash", values: usdFirst(d.codHeld).map((h) => ({ currency: h.currency, amount: h.amount, note: `${h.count} deliveries` })), href: "/accounting/settlements" },
                { label: "Eligible for advance", values: usdFirst(d.eligibleAdvance).map((e) => ({ currency: e.currency, amount: e.amount, note: `${e.count} orders, before offsets` })), href: "/accounting/advances" },
                { label: "Owed to merchants (ledger)", values: usdFirst(d.owedToMerchants).map((m) => ({ currency: m.currency, amount: m.amount, note: "" })), href: "/accounting" },
              ].map((row) => (
                <div key={row.label} className="py-3 first:pt-0">
                  <dt className="text-meta"><Link href={row.href} className="text-muted hover:text-fg">{row.label}</Link></dt>
                  <dd className="mt-1 space-y-0.5">
                    {row.values.length ? row.values.map((v) => (
                      <div key={v.currency} className="flex items-baseline justify-between gap-2">
                        <Money amount={v.amount} currency={v.currency} />
                        {v.note && <span className="text-cap text-subtle">{v.note}</span>}
                      </div>
                    )) : <span className="text-subtle">Nothing</span>}
                  </dd>
                </div>
              ))}
              <div className="pt-3">
                <dt className="text-meta"><Link href="/accounting/advances" className="text-muted hover:text-fg">Merchant advances</Link></dt>
                <dd className="mt-1 space-y-0.5">
                  {advances.length ? usdFirst(advances).map((a) => (
                    <div key={`${a.status}-${a.currency}`} className="flex items-baseline justify-between gap-2"><span className="text-muted">{a.count} {a.status.toLowerCase().replaceAll("_", " ")}</span><Money amount={a.net} currency={a.currency} size="sm" /></div>
                  )) : <span className="text-subtle">None prepared</span>}
                </dd>
              </div>
            </dl>
          </Panel>
        </div>
      )}
    </Page>
  );
}
