import { Info } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { listFeeRules } from "@/server/modules/settings/service";
import { formatDateTime, type SearchParams } from "@/lib/utils";
import { Badge } from "@/components/ui/primitives";
import { DataTable, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/page";
import { CurrencyDisplay } from "@/components/app/currency";
import { EndRuleButton, FeeRuleForm } from "./fee-rule-form";

export const metadata = { title: "Delivery fees" };

const SCOPE = { GLOBAL: "Default", ZONE: "Area", MERCHANT: "Merchant", MERCHANT_ZONE: "Merchant + area" };

export default async function FeesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("settings.view");
  const params = await searchParams;
  const canManage = hasPermission(actor.role, "fees.manage");
  const [rules, merchants, zones] = await Promise.all([
    listFeeRules(),
    db.merchant.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.zone.findMany({ orderBy: [{ sortOrder: "asc" }], select: { id: true, name: true } }),
  ]);
  type Row = (typeof rules)[number];
  const columns: Column<Row>[] = [
    { key: "scope", header: "Applies to", mobile: "title", cell: (r) => <span className="font-medium">{SCOPE[r.scope]}{r.merchant && ` · ${r.merchant.name}`}{r.zone && ` · ${r.zone.name}`}</span> },
    { key: "amount", header: "Fee", align: "end", mobile: "meta", cell: (r) => <CurrencyDisplay amount={r.amount} currency={r.currency} className="font-semibold" /> },
    { key: "from", header: "Effective from", mobile: "meta", cell: (r) => <span className="text-muted">{formatDateTime(r.effectiveFrom)}</span> },
    { key: "to", header: "Until", cell: (r) => (r.effectiveTo ? <span className="text-muted">{formatDateTime(r.effectiveTo)}</span> : <span className="text-subtle">—</span>) },
    { key: "orders", header: "Orders using it", align: "end", cell: (r) => <span className="tabular">{r._count.orders}</span> },
    { key: "status", header: "Status", mobile: "badge", cell: (r) => <Badge tone={r.effectiveTo ? "neutral" : "success"}>{r.effectiveTo ? "ended" : "active"}</Badge> },
    ...(canManage ? [{ key: "act", header: "", align: "end" as const, mobile: "hidden" as const, cell: (r: Row) => (r.effectiveTo ? null : <EndRuleButton id={r.id} />) }] : []),
  ];
  return (
    <div className="space-y-4">
      <div className="flex gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-[13px] text-muted">
        <Info className="mt-0.5 size-4 shrink-0 text-info" />
        <div>
          The most specific active rule wins: <b className="text-fg">order override → merchant + area → merchant → area → default</b>. The fee is copied onto each order when it is registered, so changing or ending a rule never alters existing orders. Rules are versioned — a new rule closes the previous one for the same target.
        </div>
      </div>
      {canManage ? <FeeRuleForm merchants={merchants} zones={zones} /> : <p className="text-[12.5px] text-muted">Only a Super Admin can change fee rules.</p>}
      <DataTable rows={rules} columns={columns} rowKey={(r) => r.id} basePath="/settings/fees" searchParams={params} empty={<EmptyState title="No fee rules" description="Orders cannot be registered until a default rule exists." />} />
    </div>
  );
}
