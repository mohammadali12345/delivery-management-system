import type { NextRequest } from "next/server";
import { hasPermission } from "@/domain/permissions";
import { getActor } from "@/server/auth/guard";
import { audit } from "@/server/audit";
import { REPORT_EXPORT_LIMIT, REPORTS, type ReportFilters } from "@/server/modules/reports/reports";
import { toCsv } from "@/lib/csv";

/** CSV export of one report with the same filters as the page (formula-safe cells). */
export async function GET(req: NextRequest) {
  const actor = await getActor();
  if (!actor || !hasPermission(actor.role, "reports.view")) return new Response("Forbidden", { status: 403 });
  const q = req.nextUrl.searchParams;
  const report = REPORTS.find((r) => r.key === q.get("report"));
  if (!report) return new Response("Unknown report", { status: 404 });
  if (!hasPermission(actor.role, report.permission)) return new Response("Forbidden", { status: 403 });
  const cur = q.get("currency");
  const filters: ReportFilters = {
    from: q.get("from") ?? undefined,
    to: q.get("to") ?? undefined,
    merchantId: q.get("merchant") ?? undefined,
    driverId: q.get("driver") ?? undefined,
    currency: cur === "USD" || cur === "LBP" ? cur : undefined,
    status: q.get("status") ?? undefined,
  };
  if (report.requires?.some((r) => (r === "merchant" ? !filters.merchantId : !filters.currency))) return new Response("Missing filters", { status: 400 });
  const result = await report.run(filters, REPORT_EXPORT_LIMIT);
  await audit({ actorId: actor.id, action: "report.export", entityType: "Report", entityId: report.key, after: { ...filters, rows: result.rows.length } });
  const csv = toCsv([result.columns.map((c) => c.label), ...result.rows.map((r) => result.columns.map((c) => r[c.key] ?? ""))]);
  const stamp = new Date().toISOString().slice(0, 10);
  // BOM so Excel opens UTF-8 (Arabic names) correctly.
  return new Response(`﻿${csv}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${report.key}-${stamp}.csv"` } });
}
