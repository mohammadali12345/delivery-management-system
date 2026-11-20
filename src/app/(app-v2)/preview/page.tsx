import Link from "next/link";
import { CircleCheck, Clock, PackageOpen, Plus, Truck, Warehouse } from "lucide-react";
import { formatMoney } from "@/domain/money";
import { hasPermission, type Permission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { dashboardData } from "@/server/modules/dashboard/queries";
import { advanceSummary, codCollected, codSeries, driverBoard, parseGrain, parseV2Range, periodBounds, periodComparison, statusGroups, volumeSeries, type Grain, type Range } from "@/server/modules/dashboard/analytics";
import { postingEnabled } from "@/server/modules/finance/common";
import { formatDate, sp, startOfBusinessDay, type SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CodChart, PerformanceChart, VolumeChart } from "@/components/v2/charts";
import { Delta, MetricTile, PageTitle, Panel, Pipeline, Segmented, SegmentBar } from "@/components/v2/ui";

export const metadata = { title: "Dashboard (preview)" };

const RANGE_LABEL: Record<Range, string> = { "7d": "last 7 days", "30d": "last 30 days", "90d": "last 90 days" };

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

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
      <PageTitle
        title="Operations overview"
        subtitle={<>{formatDate(new Date())} · {k.total.toLocaleString()} shipments on record · trends for the {RANGE_LABEL[range]}</>}
        actions={
          <>
            <Segmented label="Period" items={(["7d", "30d", "90d"] as const).map((r) => ({ href: q({ range: r, grain: null }), label: r.toUpperCase(), active: range === r }))} />
            <Segmented label="Group by" items={(["day", "week", "month"] as Grain[]).map((g) => ({ href: q({ grain: g }), label: g[0]!.toUpperCase() + g.slice(1), active: grain === g }))} />
            {hasPermission(actor.role, "orders.create") && (
              <Button asChild size="sm"><Link href="/orders/new"><Plus /> New order</Link></Button>
            )}
          </>
        }
      />

      <Pipeline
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

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricTile label="Received" value={c.received.toLocaleString()} spark={series.map((s) => s.received)} sparkColor="var(--series-1)" delta={<Delta current={c.received} previous={p.received} />} hint={`· ${receivedToday} today`} />
        <MetricTile label="Delivered" value={c.delivered.toLocaleString()} spark={series.map((s) => s.delivered)} sparkColor="var(--series-3)" delta={<Delta current={c.delivered} previous={p.delivered} />} />
        <MetricTile label="Failed attempts" value={c.failed.toLocaleString()} spark={series.map((s) => s.failed)} sparkColor="var(--status-critical)" delta={<Delta current={c.failed} previous={p.failed} goodWhenUp={false} />} />
        <MetricTile
          label="Success rate"
          value={c.rate === null ? "—" : `${(c.rate * 100).toFixed(1)}%`}
          delta={<Delta current={c.rate} previous={p.rate} format={(n) => `${Math.abs(n).toFixed(1)}%`} />}
          hint={c.rate === null ? "No completed deliveries" : undefined}
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2" title="Shipment volume" description={`Orders received vs delivered, per ${grain}`}>
          <VolumeChart data={series} grain={grain} />
        </Panel>
        <Panel title="Status distribution" description={`${live.toLocaleString()} live shipments (voided excluded)`}>
          <SegmentBar items={groups.map((g) => ({ key: g.key, label: g.label, count: g.count, color: groupColor[g.key]!, href: groupHref[g.key] }))} />
        </Panel>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title="Delivery performance" description={`Delivered vs failed attempts, per ${grain} · success = delivered ÷ (delivered + cancelled)`}>
          <PerformanceChart data={series} grain={grain} />
        </Panel>
        <Panel title="Drivers" description={`Completed in the ${RANGE_LABEL[range]} · held right now`} bodyClassName="px-0 sm:px-0 pb-1">
          {drivers.length === 0 ? (
            <p className="px-5 py-10 text-center text-[12.5px] text-subtle">No driver activity in this period.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-[12.5px]">
                <thead>
                  <tr className="text-start text-[11px] font-semibold uppercase tracking-[0.05em] text-subtle">
                    <th className="px-5 pb-2 text-start font-semibold">Driver</th>
                    <th className="pb-2 text-start font-semibold">Delivered / failed</th>
                    <th className="pb-2 text-end font-semibold">Holding</th>
                    <th className="px-5 pb-2 text-end font-semibold">Cash held</th>
                  </tr>
                </thead>
                <tbody>
                  {drivers.map((x) => (
                    <tr key={x.id} className="border-t border-border">
                      <td className="px-5 py-2.5 font-medium">{to("drivers.view", `/drivers/${x.id}`) ? <Link href={`/drivers/${x.id}`} className="hover:text-primary">{x.name}</Link> : x.name}</td>
                      <td className="py-2.5 pe-3">
                        <div className="flex items-center gap-2">
                          <div className="flex h-2 w-full max-w-[160px] gap-[2px] overflow-hidden rounded-[3px] bg-surface-3" title={`${x.delivered} delivered · ${x.failed} failed attempts`}>
                            {x.delivered > 0 && <span className="h-full" style={{ width: `${(x.delivered / maxDriver) * 100}%`, background: "var(--status-good)" }} />}
                            {x.failed > 0 && <span className="h-full" style={{ width: `${(x.failed / maxDriver) * 100}%`, background: "var(--status-critical)" }} />}
                          </div>
                          <span className="tabular whitespace-nowrap text-muted"><span className="font-medium text-fg">{x.delivered}</span> / {x.failed}</span>
                        </div>
                      </td>
                      <td className="tabular py-2.5 text-end">{x.holding}</td>
                      <td className="tabular px-5 py-2.5 text-end">{x.cash.length ? x.cash.map((m) => <div key={m.currency}>{formatMoney(m.amount, m.currency)}</div>) : <span className="text-subtle">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {canMoney && (
        <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Panel className="xl:col-span-2" title="COD collected" description={`Cash drivers recorded on delivery, per ${grain} — one currency at a time`}>
            <CodChart data={cod} grain={grain} totals={codTotals} />
          </Panel>
          <Panel title="Cash position" description={postingEnabled() ? "From the ledger" : "Posting money is switched off — nothing is paid or posted yet"}>
            <dl className="divide-y divide-border text-[12.5px]">
              {[
                { label: "Outstanding driver cash", values: d.codHeld.map((h) => ({ currency: h.currency, amount: h.amount, note: `${h.count} deliveries` })), href: "/accounting/settlements" },
                { label: "Eligible for advance", values: d.eligibleAdvance.map((e) => ({ currency: e.currency, amount: e.amount, note: `${e.count} orders, before offsets` })), href: "/accounting/advances" },
                { label: "Owed to merchants (ledger)", values: d.owedToMerchants.map((m) => ({ currency: m.currency, amount: m.amount, note: "" })), href: "/accounting" },
              ].map((row) => (
                <div key={row.label} className="py-2.5 first:pt-0">
                  <dt className="flex items-center justify-between text-muted"><Link href={row.href} className="hover:text-fg">{row.label}</Link></dt>
                  <dd className="mt-1 space-y-0.5">
                    {row.values.length ? row.values.map((v) => (
                      <div key={v.currency} className="flex items-baseline justify-between gap-2">
                        <span className="tabular text-[16px] font-semibold tracking-[-0.01em]">{formatMoney(v.amount, v.currency)}</span>
                        {v.note && <span className="text-[11.5px] text-subtle">{v.note}</span>}
                      </div>
                    )) : <span className="text-subtle">Nothing</span>}
                  </dd>
                </div>
              ))}
              <div className="py-2.5">
                <dt className="text-muted"><Link href="/accounting/advances" className="hover:text-fg">Merchant advances</Link></dt>
                <dd className="mt-1 space-y-0.5">
                  {advances.length ? advances.map((a) => (
                    <div key={`${a.status}-${a.currency}`} className="flex justify-between gap-2"><span className="text-muted">{a.count} {a.status.toLowerCase().replaceAll("_", " ")}</span><span className="tabular font-medium">{formatMoney(a.net, a.currency)}</span></div>
                  )) : <span className="text-subtle">None prepared</span>}
                </dd>
              </div>
            </dl>
          </Panel>
        </div>
      )}
    </div>
  );
}
