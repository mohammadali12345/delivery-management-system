import Link from "next/link";
import { Download, FileBarChart, Printer } from "lucide-react";
import type { Currency } from "@/generated/prisma/enums";
import { formatMoney } from "@/domain/money";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { reportsFor, type ReportFilters } from "@/server/modules/reports/reports";
import { ORDER_STATUS_LABEL } from "@/lib/labels";
import { cn, sp, type SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/primitives";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { ClearFilters, DateInputsFilter, FilterSelect } from "@/components/app/table-client";

export const metadata = { title: "Reports" };

const SHOWN = 300;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("reports.view");
  const params = await searchParams;
  const available = reportsFor(actor);
  const report = available.find((r) => r.key === sp(params, "report")) ?? available[0]!;
  const filters: ReportFilters = {
    from: sp(params, "from"),
    to: sp(params, "to"),
    merchantId: sp(params, "merchant"),
    driverId: sp(params, "driver"),
    currency: sp(params, "currency") === "LBP" ? "LBP" : sp(params, "currency") === "USD" ? "USD" : undefined,
    status: sp(params, "status"),
  };
  const missing = (report.requires ?? []).filter((r) => (r === "merchant" ? !filters.merchantId : !filters.currency));
  const [merchants, drivers, result] = await Promise.all([
    report.filters.includes("merchant") ? db.merchant.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    report.filters.includes("driver") ? db.user.findMany({ where: { role: "DRIVER" }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    missing.length ? Promise.resolve(null) : report.run(filters, SHOWN),
  ]);
  const query = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (typeof v === "string" && v ? [[k, v]] : [])));
  query.set("report", report.key);

  return (
    <PageBody>
      <PageHeader
        title="Reports"
        description="Live reports from the database. Export any report as CSV (opens in Excel), or print it / save it as PDF from the browser."
        actions={
          result && (
            <Button asChild variant="secondary">
              <a href={`/reports/export?${query.toString()}`} download><Download /> Export CSV</a>
            </Button>
          )
        }
      />
      <div className="grid gap-4 lg:grid-cols-[230px_minmax(0,1fr)] [&>*]:min-w-0">
        <nav aria-label="Reports" className="flex gap-1 overflow-x-auto lg:flex-col print:hidden">
          {available.map((r) => (
            <Link
              key={r.key}
              href={`/reports?report=${r.key}`}
              aria-current={r.key === report.key ? "page" : undefined}
              className={cn("shrink-0 rounded-md px-3 py-2 text-[13px] transition-colors", r.key === report.key ? "bg-primary-soft font-medium text-primary-soft-fg" : "text-muted hover:bg-surface-2 hover:text-fg")}
            >
              {r.title}
            </Link>
          ))}
        </nav>
        <div>
          <Card className="overflow-hidden">
            <CardHeader title={report.title} description={report.description} action={<span className="hidden text-[12px] text-subtle sm:inline print:hidden"><Printer className="me-1 inline size-3.5" />Ctrl+P to print</span>} />
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 print:hidden">
              {report.filters.includes("range") && <DateInputsFilter label="Period" />}
              {report.filters.includes("merchant") && <FilterSelect param="merchant" label="Merchant" allLabel={report.requires?.includes("merchant") ? "Choose…" : "All"} options={merchants.map((m) => ({ value: m.id, label: m.name }))} />}
              {report.filters.includes("driver") && <FilterSelect param="driver" label="Driver" options={drivers.map((d) => ({ value: d.id, label: d.name }))} />}
              {report.filters.includes("currency") && <FilterSelect param="currency" label="Currency" allLabel="Choose…" options={[{ value: "USD", label: "USD" }, { value: "LBP", label: "LBP" }]} />}
              {report.filters.includes("status") && <FilterSelect param="status" label="Status" options={Object.entries(ORDER_STATUS_LABEL).map(([v, l]) => ({ value: v, label: l }))} />}
              <ClearFilters params={["from", "to", "merchant", "driver", "currency", "status"]} />
              {report.filters.includes("range") && !filters.from && !filters.to && <span className="text-[12px] text-subtle">Default period: last 30 days</span>}
            </div>
            {!result ? (
              <EmptyState icon={FileBarChart} title={`Choose a ${missing.join(" and a ")} to run this report`} />
            ) : result.rows.length === 0 ? (
              <EmptyState icon={FileBarChart} title="No records for these filters" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-[12.5px]">
                  <thead>
                    <tr className="border-b border-border text-[11.5px] uppercase tracking-[0.04em] text-muted">
                      {result.columns.map((c) => <th key={c.key} className={cn("whitespace-nowrap px-3 py-2 font-medium", c.align === "end" ? "text-end" : "text-start")}>{c.label}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {result.rows.map((row, i) => (
                      <tr key={i} className="hover:bg-surface-2">
                        {result.columns.map((c) => {
                          const v = row[c.key];
                          const text = v === null || v === undefined ? "—" : c.money && typeof v === "string" && row.currency ? formatMoney(v, row.currency as Currency) : String(v);
                          return <td key={c.key} className={cn("px-3 py-1.5", c.align === "end" ? "tabular whitespace-nowrap text-end" : "max-w-[18rem] truncate")}>{text}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {result && (result.note || result.truncated) && (
              <div className="border-t border-border bg-surface-2 px-4 py-2.5 text-[12px] text-muted">
                {result.truncated && <>Showing the first {SHOWN} rows — the CSV export contains all of them. </>}
                {result.note}
              </div>
            )}
          </Card>
        </div>
      </div>
    </PageBody>
  );
}
