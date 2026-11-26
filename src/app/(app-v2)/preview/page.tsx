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
import { CodChart, PerformanceChart } from "@/components/v2/charts";
import { Lit, Meter, RouteHero, Spark, VolumeLux } from "@/components/v2/cinematic";
import { usdFirst } from "@/components/v2/format";
import { Delta, Money, Page, PageTitle, Panel, SegmentBar } from "@/components/v2/ui";
import { LinkTabs, Num } from "@/components/v2/motion";
import { PersonChip } from "@/components/v2/shipment";

export const metadata = { title: "Dashboard (preview)" };

// Midnight Logistics dashboard: the route band carries the light; figures, charts and
// tables around it stay quiet. Same queries as before; nothing new is calculated.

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
    // Driver cash is money: only finance roles receive it (same rule as the current dashboard).
    driverBoard(from).then((rows) => (canMoney ? rows : rows.map((r) => ({ ...r, cash: [] })))),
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
  const groupColor: Record<string, string> = { pending: "var(--node-1)", transit: "var(--node-2)", warehouse: "var(--node-3)", out: "var(--node-4)", delivered: "var(--seg-delivered)", returns: "var(--status-serious)", missing: "var(--status-critical)" };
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
  const stages = [
    { key: "pending", label: "Pending pickup", count: k.pendingPickup, hint: "Still at the merchant", href: to("orders.view.all", "/preview/orders?view=pending"), icon: <Clock /> },
    { key: "transit", label: "In transit", count: k.inTransit, hint: "With pickup employees", href: to("orders.view.all", "/preview/orders?view=transit"), icon: <PackageOpen /> },
    { key: "warehouse", label: "In warehouse", count: k.inWarehouse, hint: `${k.assignedNotLoaded} assigned, not loaded`, href: to("warehouse.view", "/preview/warehouse"), icon: <Warehouse /> },
    { key: "out", label: "Out for delivery", count: k.outForDelivery, hint: "With drivers, incl. retries", href: to("orders.view.all", "/preview/orders?view=out"), icon: <Truck /> },
    { key: "delivered", label: "Delivered today", count: k.deliveredToday, hint: `${k.failedToday} failed or postponed`, href: to("orders.view.all", "/preview/orders?view=delivered"), icon: <CircleCheck /> },
  ];
  const figures = [
    { id: "m-received", label: "Received", hint: `${receivedToday} today`, value: c.received, delta: <Delta current={c.received} previous={p.received} against={against} />, spark: series.map((x) => x.received), tone: "cyan" as const, glow: "cyan" as const },
    { id: "m-delivered", label: "Delivered", hint: undefined, value: c.delivered, delta: <Delta current={c.delivered} previous={p.delivered} against={against} />, spark: series.map((x) => x.delivered), tone: "blue" as const, glow: "green" as const },
    { id: "m-failed", label: "Failed attempts", hint: undefined, value: c.failed, delta: <Delta current={c.failed} previous={p.failed} goodWhenUp={false} against={against} />, spark: series.map((x) => x.failed), tone: "bad" as const, glow: "red" as const },
  ];

  return (
    <Page>
      <PageTitle
        eyebrow={
          <span className="flex flex-wrap items-center gap-x-2">
            {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            <span className="inline-flex items-center gap-1.5 font-normal"><span className="mn-live-dot" aria-hidden />Updated {new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>
          </span>
        }
        title="Operations"
        subtitle={<>{k.total.toLocaleString()} shipments on record · trends cover the {RANGE_LABEL[range]}</>}
        actions={
          <>
            <LinkTabs id="range" variant="pill" label="Period" items={(["7d", "30d", "90d"] as const).map((r) => ({ href: q({ range: r, grain: null }), label: r.toUpperCase(), active: range === r }))} />
            <LinkTabs id="grain" variant="pill" label="Group by" items={(["day", "week", "month"] as Grain[]).map((g) => ({ href: q({ grain: g }), label: g[0]!.toUpperCase() + g.slice(1), active: grain === g }))} />
            {hasPermission(actor.role, "orders.create") && (
              <Button asChild size="sm"><Link href="/preview/orders/new"><Plus /> New order</Link></Button>
            )}
          </>
        }
      />

      <RouteHero
        stages={stages}
        total={stages.reduce((n, x) => n + x.count, 0)}
        liveKey="out"
        exceptions={[
          { label: "Missing packages", count: d.attention.missing, href: to("orders.view.all", "/preview/orders?view=exceptions"), tone: "danger" },
          { label: "COD differences", count: d.attention.discrepancies, href: to("accounting.view", "/preview/accounting/adjustments"), tone: "danger" },
          { label: "Returns not yet back", count: k.pendingReturns, href: to("returns.view", "/preview/returns"), tone: "warning" },
          { label: "Cancellation requests", count: d.attention.cancelRequests, href: to("returns.view", "/preview/returns"), tone: "warning" },
          { label: "3+ failed attempts", count: d.attention.repeatedFailures, href: to("returns.view", "/preview/returns"), tone: "warning" },
          { label: "In warehouse > 3 days", count: d.attention.staleWarehouse, href: to("warehouse.view", "/preview/warehouse/inventory?view=awaiting&age=3"), tone: "warning" },
        ]}
      />

      {/* Figures: received, delivered and failed carry their trend; the success rate is a meter */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {figures.map((f) => (
          <Lit key={f.id} tone={f.glow} className="wb-card px-4 py-4 sm:px-5">
            <div className="flex items-baseline justify-between gap-2 text-meta font-medium text-muted">{f.label}{f.hint && <span className="font-normal text-subtle">{f.hint}</span>}</div>
            <div className="wb-fig mt-2 text-h2 font-semibold leading-none xl:text-h1"><Num id={f.id} value={f.value} /></div>
            <div className="mt-2 min-h-[18px]">{f.delta}</div>
            <div className="-mx-4 -mb-4 mt-3 h-11 overflow-hidden rounded-b-[inherit] sm:-mx-5"><Spark values={f.spark} tone={f.tone} label={`${f.label} per ${grain}, ${RANGE_LABEL[range]}`} /></div>
          </Lit>
        ))}
        <Lit tone="blue" className="wb-card px-4 py-4 sm:px-5">
          <div className="text-meta font-medium text-muted">Success rate</div>
          <div className="wb-fig mt-2 text-h2 font-semibold leading-none text-primary xl:text-h1">{c.rate === null ? "—" : <>{(c.rate * 100).toFixed(1)}<span className="text-h3 font-medium opacity-70">%</span></>}</div>
          <div className="mt-2 min-h-[18px]">{c.rate === null ? <span className="text-meta text-subtle">No completed deliveries</span> : <Delta current={c.rate} previous={p.rate} format={(n) => `${Math.abs(n).toFixed(1)}%`} against={against} />}</div>
          <div className="mt-4">{c.rate !== null && <Meter value={c.rate} label={`Success rate ${(c.rate * 100).toFixed(1)} percent`} />}</div>
        </Lit>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3 [&>*]:min-w-0">
        <Panel className="mn-lit mn-live-border xl:col-span-2" title="Received and delivered" description={`Shipments per ${grain}, ${RANGE_LABEL[range]}. Point at a series to bring it forward.`}>
          <VolumeLux data={series} unit={grain} />
        </Panel>
        <Panel title="Live shipments by state" description={`${live.toLocaleString()} shipments, voided excluded`}>
          <SegmentBar items={groups.map((g) => ({ key: g.key, label: g.label, count: g.count, color: groupColor[g.key]!, href: groupHref[g.key] }))} />
        </Panel>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3 [&>*]:min-w-0">
        <Panel
          className="xl:col-span-2"
          title="Drivers"
          description={canMoney ? `Completed in the ${RANGE_LABEL[range]}; packages and cash held right now` : `Completed in the ${RANGE_LABEL[range]}; packages held right now`}
          action={to("drivers.view", "/drivers") && <Link href="/preview/drivers" className="inline-flex items-center gap-1 text-meta font-medium text-muted hover:text-fg">All drivers <ArrowRight className="size-3.5 rtl-flip" /></Link>}
          bodyClassName="px-0 sm:px-0 pb-1 sm:pb-1"
        >
          {drivers.length === 0 ? (
            <p className="px-5 py-10 text-center text-body text-subtle">No driver activity in this period</p>
          ) : (
            <table className="w-full text-body">
              <thead>
                <tr className="wb-eyebrow">
                  <th className="px-4 pb-2 text-start font-semibold sm:px-5">Driver</th>
                  <th className="hidden pb-2 text-start font-semibold sm:table-cell">Delivered / failed</th>
                  <th className="hidden pb-2 text-end font-semibold sm:table-cell">Holding</th>
                  {canMoney && <th className="px-4 pb-2 text-end font-semibold sm:px-5">Cash held</th>}
                </tr>
              </thead>
              <tbody>
                {drivers.map((x) => (
                  <tr key={x.id} className="border-t border-border">
                    <td className="max-w-[180px] px-4 py-2.5 font-medium sm:max-w-none sm:px-5">
                      {to("drivers.view", `/drivers/${x.id}`) ? <Link href={`/preview/drivers/${x.id}`} className="hover:text-primary"><PersonChip name={x.name} /></Link> : <PersonChip name={x.name} />}
                      <div className="wb-num mt-0.5 ps-8 text-meta font-normal text-muted sm:hidden">{x.delivered} delivered · {x.failed} failed</div>
                    </td>
                    <td className="hidden py-2.5 pe-3 sm:table-cell">
                      <div className="flex items-center gap-2.5">
                        <div className="mn-track hidden h-1.5 w-full max-w-[140px] gap-[2px] overflow-hidden rounded-full md:flex" title={`${x.delivered} delivered · ${x.failed} failed attempts`}>
                          {x.delivered > 0 && <span className="h-full" style={{ width: `${(x.delivered / maxDriver) * 100}%`, background: "var(--status-good)" }} />}
                          {x.failed > 0 && <span className="h-full" style={{ width: `${(x.failed / maxDriver) * 100}%`, background: "var(--status-critical)" }} />}
                        </div>
                        <span className="wb-num whitespace-nowrap text-muted"><span className="font-medium text-fg">{x.delivered}</span> / {x.failed}</span>
                      </div>
                    </td>
                    <td className="wb-num hidden py-2.5 text-end sm:table-cell">{x.holding}</td>
                    {canMoney && <td className="whitespace-nowrap px-4 py-2.5 text-end sm:px-5">{x.cash.length ? usdFirst(x.cash).map((m) => <div key={m.currency}><Money amount={m.amount} currency={m.currency} size="sm" /></div>) : <span className="text-subtle">—</span>}</td>}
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
          {/* Cash position: one card per currency; USD and LBP are never added together */}
          <section aria-labelledby="cash-title" className="min-w-0">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 id="cash-title" className="text-ui font-semibold">Cash position</h2>
              <p className="text-meta text-muted">{postingEnabled() ? "From the ledger" : "Posting is switched off: nothing is paid or posted yet"}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
              {(["USD", "LBP"] as const).map((cur) => {
                const held = d.codHeld.find((h) => h.currency === cur);
                const elig = d.eligibleAdvance.find((e) => e.currency === cur);
                const owed = d.owedToMerchants.find((m) => m.currency === cur);
                const adv = advances.filter((x) => x.currency === cur);
                const rows = [
                  { label: "Outstanding driver cash", amount: held?.amount, note: held ? `${held.count} deliveries` : undefined, href: "/preview/accounting/settlements" },
                  { label: "Eligible for advance", amount: elig?.amount, note: elig ? `${elig.count} orders, before offsets` : undefined, href: "/preview/accounting/advances" },
                  { label: "Owed to merchants (ledger)", amount: owed?.amount, note: undefined, href: "/preview/accounting" },
                ];
                return (
                  <Lit key={cur} tone={cur === "USD" ? "blue" : "teal"} className="wb-card mn-currency-card p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="mn-currency-tag" data-currency={cur}>{cur}</span>
                      <span className="text-meta text-subtle">{cur === "USD" ? "US dollar" : "Lebanese pound"}</span>
                    </div>
                    <dl className="mt-3 divide-y divide-border">
                      {rows.map((row) => (
                        <div key={row.label} className="flex items-baseline justify-between gap-3 py-2.5 first:pt-0">
                          <dt className="min-w-0 text-meta"><Link href={row.href} className="text-muted hover:text-fg">{row.label}</Link>{row.note && <div className="text-cap text-subtle">{row.note}</div>}</dt>
                          <dd className="shrink-0">{row.amount ? <Money amount={row.amount} currency={cur} /> : <span className="text-meta text-subtle">Nothing</span>}</dd>
                        </div>
                      ))}
                      <div className="flex items-baseline justify-between gap-3 pt-2.5">
                        <dt className="text-meta"><Link href="/preview/accounting/advances" className="text-muted hover:text-fg">Merchant advances</Link></dt>
                        <dd className="space-y-0.5 text-end">
                          {adv.length ? adv.map((x) => (
                            <div key={x.status} className="flex items-baseline justify-end gap-2"><span className="text-cap text-subtle">{x.count} {x.status.toLowerCase().replaceAll("_", " ")}</span><Money amount={x.net} currency={cur} size="sm" /></div>
                          )) : <span className="text-meta text-subtle">None prepared</span>}
                        </dd>
                      </div>
                    </dl>
                  </Lit>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </Page>
  );
}
