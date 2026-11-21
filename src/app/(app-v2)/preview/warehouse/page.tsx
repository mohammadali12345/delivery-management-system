import Link from "next/link";
import { ArrowRight, ScanLine } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { incomingPickups, listBatches } from "@/server/modules/batches/queries";
import { AWAITING_DISPATCH, inventorySummary } from "@/server/modules/warehouse/inventory";
import { addDays, formatDateTime, formatRelative } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StartReceiptV2 } from "@/components/v2/start-receipt";
import { plural } from "@/components/v2/format";
import { Page, PageTitle, Panel, StatStrip } from "@/components/v2/ui";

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
    <Page>
      <PageTitle
        title="Warehouse"
        subtitle="Counted from physical custody: a package is here only after a receipt or check-in scan"
        actions={
          <>
            <Button asChild variant="secondary" size="sm"><Link href={inv()}>Inventory</Link></Button>
            {canScan && <Button asChild size="sm"><a href="#receive"><ScanLine /> Receive packages</a></Button>}
          </>
        }
      />

      <StatStrip
        size="md"
        stats={[
          { id: "w-inbound", label: "Inbound", value: summary.inbound, hint: plural(incoming.length, "batch", "batches") + " to receive" },
          { id: "w-in", label: "In warehouse", value: summary.inWarehouse, hint: `${summary.receivedToday} received today`, href: inv() },
          { id: "w-await", label: "Awaiting dispatch", value: summary.awaiting, href: inv("awaiting") },
          { id: "w-ret", label: "Returns held", value: summary.returnsHeld, href: inv("returns") },
          { id: "w-old", label: "Older than 3 days", value: stale, tone: stale ? "warn" : undefined, href: "/warehouse/inventory?view=awaiting&age=3" },
          { id: "w-miss", label: "Missing", value: summary.missing, tone: summary.missing ? "bad" : undefined, href: inv("missing") },
        ]}
      />

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3 [&>*]:min-w-0">
        <div className="space-y-5 xl:col-span-2">
          {openReceipts.length > 0 && (
            <Panel title="Receipts in progress" description="Open one to continue scanning" bodyClassName="px-0 sm:px-0 pb-1 sm:pb-1">
              <ul className="divide-y divide-border">
                {openReceipts.map((b) => {
                  const pct = b.expected ? Math.round((b.scanned / b.expected) * 100) : 0;
                  return (
                    <li key={b.id}>
                      <Link href={`/preview/warehouse/receive/${b.id}`} className="grid gap-2 px-4 py-3 transition-colors hover:bg-surface-2 sm:grid-cols-[minmax(150px,auto)_1fr_auto] sm:items-center sm:gap-4 sm:px-5">
                        <span className="wb-code text-body font-medium">{b.code}</span>
                        <span className="flex items-center gap-3">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3" aria-label={`${pct}% received`}><span className="block h-full rounded-full bg-[var(--status-good)]" style={{ width: `${pct}%` }} /></span>
                          <span className="wb-num whitespace-nowrap text-body"><span className="font-semibold">{b.scanned}</span><span className="text-muted"> / {b.expected}</span></span>
                        </span>
                        <span className="text-meta text-subtle">{b.unexpected > 0 && <span className="me-2 text-warning-fg">{b.unexpected} not on list</span>}opened {formatRelative(b.openedAt)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}
          {canScan && (
            <div id="receive" className="scroll-mt-4">
              <Panel title="Incoming pickup batches" description="Select what was handed over and open one receipt, or open an exceptions receipt for stray or found packages">
                <StartReceiptV2
                  basePath="/preview/warehouse/receive"
                  incoming={incoming.map((b) => ({ id: b.id, code: b.code, merchantName: b.merchant?.name ?? "—", assigneeName: b.assignee?.name ?? "Unassigned", closedAt: b.closedAt?.toISOString() ?? null, inbound: b.inbound }))}
                />
              </Panel>
            </div>
          )}
          <Panel title="Recent receipts" action={<Link href={inv("history")} className="inline-flex items-center gap-1 text-meta font-medium text-muted hover:text-fg">Receiving history <ArrowRight className="size-3.5 rtl-flip" /></Link>} bodyClassName="px-0 sm:px-0 pb-1 sm:pb-1">
            {recent.length === 0 ? (
              <p className="px-5 py-8 text-center text-body text-subtle">No closed receipts yet</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-body">
                  <thead>
                    <tr className="wb-eyebrow">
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
                        <td className="px-5 py-2.5"><Link href={`/warehouse/receive/${b.id}`} className="wb-code font-medium hover:text-primary">{b.code}</Link></td>
                        <td className="wb-num py-2.5 text-muted">{b.closedAt ? formatDateTime(b.closedAt) : "—"}</td>
                        <td className="wb-num py-2.5 text-end">{b.scanned + b.unexpected}</td>
                        <td className={`wb-num py-2.5 text-end ${b.missing ? "font-medium text-danger-fg" : "text-subtle"}`}>{b.missing}</td>
                        <td className={`wb-num px-5 py-2.5 text-end ${b.unexpected ? "text-warning-fg" : "text-subtle"}`}>{b.unexpected}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
        <Panel title="Awaiting dispatch by area" description={`${plural(summary.awaiting, "package")} ready to assign`} className="h-fit xl:sticky xl:top-4">
          {byZone.length ? (
            <ul className="space-y-3">
              {byZone.map((z) => {
                const zone = zones.find((x) => x.id === z.zoneId);
                return (
                  <li key={z.zoneId}>
                    <div className="flex justify-between gap-3 text-body"><span className="truncate"><span className="font-medium">{zone?.name}</span> <span className="text-subtle">· {zone?.region}</span></span><span className="wb-num font-medium">{z._count}</span></div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-primary" style={{ width: `${(z._count / max) * 100}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-6 text-center text-body text-subtle">Nothing waiting for dispatch</p>
          )}
        </Panel>
      </div>
    </Page>
  );
}
