import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { dailySeries, driverPerformance, parseRange, rangeStart } from "@/server/modules/dashboard/queries";
import { formatPercent, sp, type SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/primitives";
import { Tip } from "@/components/ui/overlays";
import { PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { DateRangeFilter } from "@/components/app/table-client";
import { DeliveryTrendChart } from "@/components/app/charts";

export const metadata = { title: "Reports" };

type Outcome = { id: string; label: string; total: number; delivered: number; cancelled: number };

function summarise<T extends { status: string; _count: number }>(rows: T[], key: (r: T) => string, label: (id: string) => string): Outcome[] {
  const map = new Map<string, Outcome>();
  for (const r of rows) {
    const id = key(r);
    const e = map.get(id) ?? { id, label: label(id), total: 0, delivered: 0, cancelled: 0 };
    e.total += r._count;
    if (r.status === "DELIVERED") e.delivered += r._count;
    if (r.status === "CANCELLED") e.cancelled += r._count;
    map.set(id, e);
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

function OutcomeTable({ rows }: { rows: Outcome[] }) {
  return (
    <table className="w-full text-[13px]">
      <thead>
        <tr className="border-b border-border text-[11.5px] uppercase tracking-[0.04em] text-muted">
          <th className="px-4 py-2 text-start font-medium">Name</th>
          <th className="px-3 py-2 text-end font-medium">Orders</th>
          <th className="px-3 py-2 text-end font-medium">Delivered</th>
          <th className="px-4 py-2 text-end font-medium">Success</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {rows.slice(0, 10).map((s) => (
          <tr key={s.id} className="hover:bg-surface-2">
            <td className="px-4 py-2 font-medium">{s.label}</td>
            <td className="tabular px-3 py-2 text-end">{s.total}</td>
            <td className="tabular px-3 py-2 text-end">{s.delivered}</td>
            <td className="tabular px-4 py-2 text-end">{formatPercent(s.delivered + s.cancelled ? s.delivered / (s.delivered + s.cancelled) : null, 0)}</td>
          </tr>
        ))}
        {rows.length === 0 && (
          <tr><td colSpan={4} className="px-4 py-6 text-center text-subtle">No data in this period</td></tr>
        )}
      </tbody>
    </table>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission("reports.view");
  const params = await searchParams;
  const range = parseRange(sp(params, "range"));
  const from = rangeStart(range);

  const [series, drivers, byMerchant, byZone] = await Promise.all([
    dailySeries(range === "today" ? new Date(from.getTime() - 6 * 86400000) : from),
    driverPerformance(from, 20),
    db.order.groupBy({ by: ["merchantId", "status"], where: { createdAt: { gte: from } }, _count: true }),
    db.order.groupBy({ by: ["zoneId", "status"], where: { createdAt: { gte: from } }, _count: true }),
  ]);
  const [merchants, zones] = await Promise.all([
    db.merchant.findMany({ select: { id: true, name: true } }),
    db.zone.findMany({ select: { id: true, name: true } }),
  ]);
  const m = summarise(byMerchant, (r) => r.merchantId, (id) => merchants.find((x) => x.id === id)?.name ?? "—");
  const z = summarise(byZone, (r) => r.zoneId, (id) => zones.find((x) => x.id === id)?.name ?? "—");
  const d: Outcome[] = drivers.map((x) => ({ id: x.id, label: x.name, total: x.delivered + x.cancelled, delivered: x.delivered, cancelled: x.cancelled }));

  return (
    <PageBody>
      <PageHeader
        title="Reports"
        description="Operational performance by period, merchant, area and driver."
        actions={
          <>
            <DateRangeFilter />
            <Tip content="Excel / PDF exports arrive in Phase 7">
              <span><Button variant="secondary" disabled><Download /> Export</Button></span>
            </Tip>
          </>
        }
      />
      <PreviewBanner phase={7}>The tables and chart below are live. Financial reports, saved report definitions and Excel/PDF exports arrive in Phase 7.</PreviewBanner>
      <Card className="mb-4">
        <CardHeader title="Volume and outcomes" description="Created, delivered and cancelled per day" />
        <div className="px-2 pb-3 pt-4 sm:px-4"><DeliveryTrendChart data={series} /></div>
      </Card>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="overflow-hidden"><CardHeader title="By merchant" description="Orders registered in period" /><div className="overflow-x-auto"><OutcomeTable rows={m} /></div></Card>
        <Card className="overflow-hidden"><CardHeader title="By area" description="Orders registered in period" /><div className="overflow-x-auto"><OutcomeTable rows={z} /></div></Card>
        <Card className="overflow-hidden"><CardHeader title="By driver" description="Outcomes in period" /><div className="overflow-x-auto"><OutcomeTable rows={d} /></div></Card>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {[
          { Icon: FileSpreadsheet, t: "Merchant statements (Excel)", d: "Per-merchant ledger statements" },
          { Icon: FileText, t: "Driver settlement reports (PDF)", d: "Printable end-of-shift reconciliation" },
        ].map(({ Icon, t, d }) => (
          <Card key={t} className="flex items-center gap-3 border-dashed p-4 opacity-80">
            <span className="grid size-9 place-items-center rounded-lg bg-surface-3 text-muted"><Icon className="size-4" /></span>
            <div className="flex-1"><div className="text-[13.5px] font-medium">{t}</div><div className="text-[12px] text-muted">{d}</div></div>
            <span className="rounded-full border border-dashed border-border-strong px-2 py-0.5 text-[11px] text-muted">Phase 7</span>
          </Card>
        ))}
      </div>
    </PageBody>
  );
}
