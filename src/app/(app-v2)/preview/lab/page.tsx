import Link from "next/link";
import { CircleCheck, Clock, FlaskConical, PackageOpen, Plus, Truck, Warehouse } from "lucide-react";
import { hasPermission, type Permission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { dashboardData } from "@/server/modules/dashboard/queries";
import { driverBoard, parseV2Range, periodBounds, periodComparison, statusGroups, volumeSeries, type Range } from "@/server/modules/dashboard/analytics";
import { postingEnabled } from "@/server/modules/finance/common";
import { sp, type SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { LabTheme, Lit, Meter, RouteHero, Spark, VolumeLux } from "@/components/v2/cinematic";
import { usdFirst } from "@/components/v2/format";
import { LinkTabs } from "@/components/v2/motion";
import { Delta, Money, Page, SegmentBar } from "@/components/v2/ui";
import { PersonChip } from "@/components/v2/shipment";
import { Num } from "@/components/v2/motion";

export const metadata = { title: "Visual direction lab (preview)" };

const TREATMENTS = [
  { key: "midnight", name: "D · Midnight", line: "Midnight Logistics: layered navy surfaces, electric blue for action, cyan light for routes and focus, a glowing shipment network behind the pipeline." },
  { key: "harbour", name: "A · Harbour", line: "Navy control tower, petrol to teal light, cool paper. The closest evolution of Waybill." },
  { key: "tidewater", name: "B · Tidewater", line: "Deep petrol on warm paper, with a brass thread for things that move: parcels, the active route, the call to action's edge." },
  { key: "nightshift", name: "C · Night shift", line: "Dark-first control room: ink surfaces, teal light, a travelling border on the main chart when you hover it." },
] as const;
type Treatment = (typeof TREATMENTS)[number]["key"];
const RANGE_LABEL: Record<Range, string> = { "7d": "last 7 days", "30d": "last 30 days", "90d": "last 90 days" };

export default async function VisualLab({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("dashboard.view");
  const params = await searchParams;
  const t: Treatment = (TREATMENTS.find((x) => x.key === sp(params, "t"))?.key ?? "midnight") as Treatment;
  const range = parseV2Range(sp(params, "range"));
  const { from } = periodBounds(range);
  const to = (perm: Permission, href: string) => (hasPermission(actor.role, perm) ? href : undefined);
  const canMoney = hasPermission(actor.role, "accounting.view");

  // Same queries as the dashboard: nothing new is calculated here.
  const [d, series, groups, cmp, drivers] = await Promise.all([dashboardData("today"), volumeSeries(from, "day"), statusGroups(), periodComparison(range), driverBoard(from)]);
  const k = d.kpis;
  const c = cmp.current;
  const p = cmp.previous;
  const href = (patch: Record<string, string>) => {
    const u = new URLSearchParams({ t, range, ...patch });
    return `/preview/lab?${u.toString()}`;
  };
  const stages = [
    { key: "pending", label: "Pending pickup", count: k.pendingPickup, hint: "Still at the merchant", href: to("orders.view.all", "/preview/orders?view=pending"), icon: <Clock /> },
    { key: "transit", label: "In transit", count: k.inTransit, hint: "With pickup employees", href: to("orders.view.all", "/preview/orders?view=transit"), icon: <PackageOpen /> },
    { key: "warehouse", label: "In warehouse", count: k.inWarehouse, hint: `${k.assignedNotLoaded} assigned, not loaded`, href: to("warehouse.view", "/preview/warehouse"), icon: <Warehouse /> },
    { key: "out", label: "Out for delivery", count: k.outForDelivery, hint: "With drivers, incl. retries", href: to("orders.view.all", "/preview/orders?view=out"), icon: <Truck /> },
    { key: "delivered", label: "Delivered today", count: k.deliveredToday, hint: `${k.failedToday} failed or postponed`, href: to("orders.view.all", "/preview/orders?view=delivered"), icon: <CircleCheck /> },
  ];
  const against = `previous ${RANGE_LABEL[range].replace("last ", "")}`;
  const groupColor: Record<string, string> = { pending: "var(--node-1)", transit: "var(--node-2)", warehouse: "var(--node-3)", out: "var(--node-4)", delivered: "var(--seg-delivered, var(--primary))", returns: "var(--status-serious)", missing: "var(--status-critical)" };
  const maxDriver = Math.max(1, ...drivers.map((x) => x.delivered + x.failed));
  const figures = [
    { id: "lab-received", label: "Received", value: c.received, delta: <Delta current={c.received} previous={p.received} against={against} />, spark: series.map((x) => x.received), tone: "cyan" as const },
    { id: "lab-delivered", label: "Delivered", value: c.delivered, delta: <Delta current={c.delivered} previous={p.delivered} against={against} />, spark: series.map((x) => x.delivered), tone: "blue" as const },
    { id: "lab-failed", label: "Failed attempts", value: c.failed, delta: <Delta current={c.failed} previous={p.failed} goodWhenUp={false} against={against} />, spark: series.map((x) => x.failed), tone: "bad" as const },
  ];

  return (
    <>
      {/* The wrapper carries the treatment in the server HTML (no flash); LabTheme mirrors it on
          <html> after load so the shell, menus and dialogs follow. */}
      <LabTheme treatment={t} />
      <div data-lab={t} className="lab-scope">
      <Page>
        {/* Experiment bar */}
        <div className="wb-card mb-6 flex flex-col gap-3 px-4 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[var(--r-md)] bg-primary-soft text-primary-soft-fg"><FlaskConical className="size-4" aria-hidden /></span>
            <div className="min-w-0">
              <div className="text-body font-semibold">Visual direction lab</div>
              <p className="text-meta text-muted">{TREATMENTS.find((x) => x.key === t)!.line} Only this page changes; real data, no effect on other screens.</p>
            </div>
          </div>
          <div className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]"><LinkTabs id="lab-t" variant="pill" label="Treatment" items={TREATMENTS.map((x) => ({ href: href({ t: x.key }), label: x.name, active: x.key === t }))} /></div>
        </div>

        {/* Title row: one special button, routine ones stay plain */}
        <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="mb-1 flex items-center gap-2 text-meta font-medium text-subtle">
              {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
              <span className="inline-flex items-center gap-1.5 font-normal"><span className="lab-live-dot" aria-hidden />Updated {new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span>
            </div>
            <h1 className="wb-fig text-h2 font-semibold sm:text-h1">Operations</h1>
            <p className="mt-1 text-body text-muted">{k.total.toLocaleString()} shipments on record · trends cover the {RANGE_LABEL[range]}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <LinkTabs id="lab-range" variant="pill" label="Period" items={(["7d", "30d", "90d"] as const).map((r) => ({ href: href({ range: r }), label: r.toUpperCase(), active: range === r }))} />
            <Button asChild variant="secondary" size="sm" className="lab-quiet"><Link href="/preview/orders">Shipments</Link></Button>
            {hasPermission(actor.role, "orders.create") && <Button asChild size="sm" className="lab-cta"><Link href="/orders/new"><Plus /> New order</Link></Button>}
          </div>
        </div>

        <RouteHero
          stages={stages}
          total={stages.reduce((a, s) => a + s.count, 0)}
          liveKey="out"
          exceptions={[
            { label: "Missing packages", count: d.attention.missing, href: to("orders.view.all", "/preview/orders?view=exceptions"), tone: "danger" },
            { label: "COD differences", count: d.attention.discrepancies, href: to("accounting.view", "/accounting/adjustments"), tone: "danger" },
            { label: "Returns not yet back", count: k.pendingReturns, href: to("returns.view", "/returns"), tone: "warning" },
            { label: "Cancellation requests", count: d.attention.cancelRequests, href: to("returns.view", "/returns"), tone: "warning" },
            { label: "3+ failed attempts", count: d.attention.repeatedFailures, href: to("returns.view", "/returns"), tone: "warning" },
            { label: "In warehouse > 3 days", count: d.attention.staleWarehouse, href: to("warehouse.view", "/warehouse/inventory?view=awaiting&age=3"), tone: "warning" },
          ]}
        />

        {/* Figures: separate lit cards; the success rate is the one figure that matters most */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {figures.map((f) => (
            <Lit key={f.id} className="wb-card px-4 py-4 sm:px-5">
              <div className="text-meta font-medium text-muted">{f.label}</div>
              <div className="wb-fig mt-2 text-h2 font-semibold leading-none xl:text-h1"><Num id={f.id} value={f.value} /></div>
              <div className="mt-2 min-h-[18px]">{f.delta}</div>
              <div className="-mx-4 -mb-4 mt-3 h-11 overflow-hidden rounded-b-[inherit] sm:-mx-5"><Spark values={f.spark} tone={f.tone} label={`${f.label} per day, ${RANGE_LABEL[range]}`} /></div>
            </Lit>
          ))}
          <Lit className="wb-card px-4 py-4 sm:px-5">
            <div className="text-meta font-medium text-muted">Success rate</div>
            <div className="wb-fig mt-2 text-h2 font-semibold leading-none text-primary xl:text-h1">{c.rate === null ? "—" : <>{(c.rate * 100).toFixed(1)}<span className="text-h3 font-medium opacity-70">%</span></>}</div>
            <div className="mt-2 min-h-[18px]">{c.rate === null ? <span className="text-meta text-subtle">No completed deliveries</span> : <Delta current={c.rate} previous={p.rate} format={(n) => `${Math.abs(n).toFixed(1)}%`} against={against} />}</div>
            <div className="mt-4">{c.rate !== null && <Meter value={c.rate} label={`Success rate ${(c.rate * 100).toFixed(1)} percent`} />}</div>
          </Lit>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3 [&>*]:min-w-0">
          <Lit as="section" className="wb-card lab-live-border p-4 sm:p-5 xl:col-span-2">
            <h2 className="text-ui font-semibold">Received and delivered</h2>
            <p className="mt-0.5 text-meta text-muted">Per day, {RANGE_LABEL[range]}. Point at a series to bring it forward.</p>
            <div className="mt-4"><VolumeLux data={series} /></div>
          </Lit>
          <Lit as="section" className="wb-card p-4 sm:p-5">
            <h2 className="text-ui font-semibold">Live shipments by state</h2>
            <p className="mb-3 mt-0.5 text-meta text-muted">{groups.reduce((a, g) => a + g.count, 0).toLocaleString()} shipments, voided excluded</p>
            <SegmentBar items={groups.map((g) => ({ key: g.key, label: g.label, count: g.count, color: groupColor[g.key]! }))} />
          </Lit>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3 [&>*]:min-w-0">
          <Lit as="section" className="wb-card overflow-hidden xl:col-span-2">
            <div className="px-4 pt-4 sm:px-5">
              <h2 className="text-ui font-semibold">Drivers</h2>
              <p className="mt-0.5 text-meta text-muted">Completed in the {RANGE_LABEL[range]}; cash held right now</p>
            </div>
            <table className="mt-3 w-full text-body">
              <thead><tr className="wb-eyebrow"><th className="px-4 pb-2 text-start font-semibold sm:px-5">Driver</th><th className="hidden pb-2 text-start font-semibold sm:table-cell">Delivered / failed</th><th className="px-4 pb-2 text-end font-semibold sm:px-5">Cash held</th></tr></thead>
              <tbody>
                {drivers.map((x) => (
                  <tr key={x.id} className="group border-t border-border transition-colors duration-100 hover:bg-[var(--surface-2)]">
                    <td className="px-4 py-2.5 sm:px-5"><PersonChip name={x.name} /><div className="wb-num mt-0.5 ps-8 text-meta text-muted sm:hidden">{x.delivered} delivered · {x.failed} failed</div></td>
                    <td className="hidden py-2.5 pe-3 sm:table-cell">
                      <div className="flex items-center gap-2.5">
                        <div className="lab-track relative hidden h-1.5 w-full max-w-[160px] overflow-hidden rounded-full bg-surface-3 md:block">
                          <span className="absolute inset-y-0 start-0 rounded-full bg-[var(--status-good)] transition-[filter] group-hover:brightness-110" style={{ width: `${(x.delivered / maxDriver) * 100}%` }} />
                          {x.failed > 0 && <span className="absolute inset-y-0 rounded-full bg-[var(--status-critical)]" style={{ insetInlineStart: `${(x.delivered / maxDriver) * 100}%`, width: `${(x.failed / maxDriver) * 100}%` }} />}
                        </div>
                        <span className="wb-num whitespace-nowrap text-muted"><span className="font-medium text-fg">{x.delivered}</span> / {x.failed}</span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-end sm:px-5">{x.cash.length ? usdFirst(x.cash).map((m) => <div key={m.currency}><Money amount={m.amount} currency={m.currency} size="sm" /></div>) : <span className="text-subtle">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Lit>
          {canMoney ? (
            <Lit as="section" className="wb-card p-4 sm:p-5">
              <h2 className="text-ui font-semibold">Cash position</h2>
              <p className="mt-0.5 text-meta text-muted">{postingEnabled() ? "From the ledger" : "Posting is switched off: nothing is paid or posted yet"}</p>
              <dl className="mt-3 divide-y divide-border">
                {[
                  { label: "Outstanding driver cash", values: usdFirst(d.codHeld) },
                  { label: "Eligible for advance", values: usdFirst(d.eligibleAdvance) },
                ].map((row) => (
                  <div key={row.label} className="py-3 first:pt-0">
                    <dt className="text-meta text-muted">{row.label}</dt>
                    <dd className="mt-1 space-y-0.5">{row.values.length ? row.values.map((v) => <div key={v.currency}><Money amount={v.amount} currency={v.currency} /></div>) : <span className="text-subtle">Nothing</span>}</dd>
                  </div>
                ))}
              </dl>
            </Lit>
          ) : (
            <div />
          )}
        </div>
      </Page>
      </div>
    </>
  );
}
