import Link from "next/link";
import { ArrowRight, ScanLine } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { incomingPickups, listBatches } from "@/server/modules/batches/queries";
import { AWAITING_DISPATCH, inventorySummary } from "@/server/modules/warehouse/inventory";
import { addDays, formatDateTime, formatRelative } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StartReceipt } from "@/app/(app)/warehouse/receive/start-receipt";
import { MetricTile, PageTitle, Panel } from "@/components/v2/ui";

export const metadata = { title: "Warehouse (preview)" };

export default async function PreviewWarehouse() {
  const actor = await requirePermission("warehouse.view");
  const canScan = hasPermission(actor.role, "warehouse.scan");
  const now = new Date();
  const [summary, stale, byZone, openReceipts, recent, incoming] = await Promise.all([
    inventorySummary(now),
    db.order.count({ where: { ...AWAITING_DISPATCH, receivedAt: { lt: addDays(now, -3) } } }),
    db.order.groupBy({ by: ["zoneId"], where: AWAITING_DISPATCH, _count: true, orderBy: { _count: { zoneId: "desc" } } }),
    listBatches("WAREHOUSE_RECEIPT", { status: "OPEN" }),
    listBatches("WAREHOUSE_RECEIPT", { take: 8, notStatus: "OPEN" }),
    canScan ? incomingPickups() : Promise.resolve([]),
  ]);
  const zones = await db.zone.findMany({ where: { id: { in: byZone.map((z) => z.zoneId) } }, select: { id: true, name: true, region: true } });
  const max = byZone[0]?._count ?? 1;
  const inv = (view?: string) => `/warehouse/inventory${view ? `?view=${view}` : ""}`;

  return (
    <div className="mx-auto w-full max-w-[1480px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
      <PageTitle
        title="Warehouse"
        subtitle="Inventory counted from physical custody: a package is here only after a receipt or check-in scan."
        actions={
          <>
            <Button asChild variant="secondary" size="sm"><Link href={inv()}>Inventory</Link></Button>
            {canScan && <Button asChild size="sm"><a href="#receive"><ScanLine /> Receive packages</a></Button>}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <MetricTile label="Inbound" value={summary.inbound} hint={`${incoming.length} batch${incoming.length === 1 ? "" : "es"} to receive`} />
        <MetricTile label="In warehouse" value={summary.inWarehouse} hint={`${summary.receivedToday} received today`} href={inv()} />
        <MetricTile label="Awaiting dispatch" value={summary.awaiting} href={inv("awaiting")} />
        <MetricTile label="Returns held" value={summary.returnsHeld} href={inv("returns")} />
        <MetricTile label="Older than 3 days" value={<span className={stale ? "text-warning-fg" : undefined}>{stale}</span>} href="/warehouse/inventory?view=awaiting&age=3" />
        <MetricTile label="Missing" value={<span className={summary.missing ? "text-danger-fg" : undefined}>{summary.missing}</span>} href={inv("missing")} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          {openReceipts.length > 0 && (
            <Panel title="Receipts in progress" description="Open one to continue scanning">
              <ul className="grid gap-3 sm:grid-cols-2">
                {openReceipts.map((b) => {
                  const pct = b.expected ? Math.round((b.scanned / b.expected) * 100) : 0;
                  return (
                    <li key={b.id}>
                      <Link href={`/preview/warehouse/receive/${b.id}`} className="block rounded-lg border border-border p-3.5 transition-colors hover:border-border-strong hover:bg-surface-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[13px] font-semibold">{b.code}</span>
                          <span className="text-[11.5px] text-subtle">{formatRelative(b.openedAt)}</span>
                        </div>
                        <div className="mt-2 flex items-baseline justify-between text-[12.5px]">
                          <span><span className="tabular text-[18px] font-semibold">{b.scanned}</span><span className="text-muted"> / {b.expected} received</span></span>
                          {b.unexpected > 0 && <span className="text-warning-fg">{b.unexpected} not on list</span>}
                        </div>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-label={`${pct}% received`}>
                          <div className="h-full rounded-full bg-success" style={{ width: `${pct}%` }} />
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}
          {canScan && (
            <div id="receive" className="scroll-mt-4">
              <Panel title="Incoming pickup batches" description="Select what was handed over and open one receipt — or open an exceptions receipt for stray or found packages">
                <StartReceipt
                  basePath="/preview/warehouse/receive"
                  incoming={incoming.map((b) => ({ id: b.id, code: b.code, merchantName: b.merchant?.name ?? "—", assigneeName: b.assignee?.name ?? "Unassigned", closedAt: b.closedAt?.toISOString() ?? null, inbound: b.inbound }))}
                />
              </Panel>
            </div>
          )}
          <Panel title="Recent receipts" action={<Link href={inv("history")} className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-fg">Receiving history <ArrowRight className="size-3.5 rtl-flip" /></Link>} bodyClassName="px-0 sm:px-0 pb-1">
            {recent.length === 0 ? (
              <p className="px-5 py-8 text-center text-[12.5px] text-subtle">No closed receipts yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-[12.5px]">
                  <thead>
                    <tr className="text-[11px] uppercase tracking-[0.05em] text-subtle">
                      <th className="px-5 pb-2 text-start font-semibold">Receipt</th>
                      <th className="pb-2 text-start font-semibold">Closed</th>
                      <th className="pb-2 text-end font-semibold">Received</th>
                      <th className="pb-2 text-end font-semibold">Missing</th>
                      <th className="px-5 pb-2 text-end font-semibold">Not on list</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((b) => (
                      <tr key={b.id} className="border-t border-border">
                        <td className="px-5 py-2.5"><Link href={`/warehouse/receive/${b.id}`} className="font-mono font-medium hover:text-primary">{b.code}</Link></td>
                        <td className="py-2.5 text-muted">{b.closedAt ? formatDateTime(b.closedAt) : "—"}</td>
                        <td className="tabular py-2.5 text-end">{b.scanned + b.unexpected}</td>
                        <td className={`tabular py-2.5 text-end ${b.missing ? "font-medium text-danger-fg" : "text-subtle"}`}>{b.missing}</td>
                        <td className={`tabular px-5 py-2.5 text-end ${b.unexpected ? "text-warning-fg" : "text-subtle"}`}>{b.unexpected}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
        <Panel title="Awaiting dispatch by area" description={`${summary.awaiting} packages ready to assign`} className="h-fit">
          {byZone.length ? (
            <ul className="space-y-2.5">
              {byZone.map((z) => {
                const zone = zones.find((x) => x.id === z.zoneId);
                return (
                  <li key={z.zoneId}>
                    <div className="flex justify-between text-[12.5px]"><span><span className="font-medium">{zone?.name}</span> <span className="text-subtle">· {zone?.region}</span></span><span className="tabular font-medium">{z._count}</span></div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-[var(--series-1)]" style={{ width: `${(z._count / max) * 100}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-6 text-center text-[12.5px] text-subtle">Nothing waiting for dispatch.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
