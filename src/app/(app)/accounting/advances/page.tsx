import Link from "next/link";
import { HandCoins } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { eligibleSummary } from "@/server/modules/finance/advances";
import { postingEnabled } from "@/server/modules/finance/common";
import { listAdvances, type AdvanceRow } from "@/server/modules/finance/queries";
import { formatDateTime, sp, type SearchParams } from "@/lib/utils";
import { ADVANCE_TONE } from "@/lib/labels";
import { Badge } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { CurrencyDisplay } from "@/components/app/currency";
import { PostingBanner } from "@/components/app/posting-banner";
import { PrepareDraftButton } from "../finance-buttons";

export const metadata = { title: "Merchant advances" };

type Row = { key: string; merchantId: string; name: string; currency: "USD" | "LBP"; count: number; cod: string; fees: string; net: string; draftId: string | null };

export default async function AdvancesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("accounting.view");
  const canPrepare = hasPermission(actor.role, "accounting.advances");
  const params = await searchParams;
  const view = sp(params, "view") ?? "eligible";
  const [eligible, drafts, list] = await Promise.all([
    eligibleSummary(),
    db.merchantAdvance.findMany({ where: { status: "DRAFT" }, select: { id: true, merchantId: true, currency: true } }),
    view === "eligible" ? Promise.resolve([] as AdvanceRow[]) : listAdvances({ status: view === "open" ? ["DRAFT", "APPROVED", "PARTIALLY_PAID"] : ["PAID", "VOIDED"] }),
  ]);
  const merchants = await db.merchant.findMany({ where: { id: { in: eligible.map((e) => e.merchantId) } }, select: { id: true, name: true } });
  const rows: Row[] = eligible
    .map((g) => ({
      key: `${g.merchantId}-${g.currency}`,
      merchantId: g.merchantId,
      name: merchants.find((m) => m.id === g.merchantId)?.name ?? "—",
      currency: g.currency,
      count: g.count,
      cod: g.gross.toStorage(),
      fees: g.fees.toStorage(),
      net: g.net.toStorage(),
      draftId: drafts.find((d) => d.merchantId === g.merchantId && d.currency === g.currency)?.id ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const eligibleColumns: Column<Row>[] = [
    { key: "merchant", header: "Merchant", mobile: "title", cell: (r) => <Link href={`/merchants/${r.merchantId}?tab=finance`} className="font-medium hover:text-primary">{r.name}</Link> },
    { key: "currency", header: "Currency", mobile: "badge", cell: (r) => <span className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[11.5px]">{r.currency}</span> },
    { key: "count", header: "Eligible orders", align: "end", mobile: "meta", cell: (r) => <span className="tabular">{r.count}</span> },
    { key: "cod", header: "COD total", align: "end", mobile: "meta", cell: (r) => <CurrencyDisplay amount={r.cod} currency={r.currency} /> },
    { key: "fees", header: "Delivery fees", align: "end", cell: (r) => <CurrencyDisplay amount={`-${r.fees}`} currency={r.currency} muted /> },
    { key: "net", header: "Before offsets", align: "end", mobile: "meta", cell: (r) => <CurrencyDisplay amount={r.net} currency={r.currency} className="font-semibold" /> },
    ...(canPrepare ? [{ key: "action", header: "", align: "end" as const, mobile: "meta" as const, cell: (r: Row) => <PrepareDraftButton merchantId={r.merchantId} currency={r.currency} existingId={r.draftId} /> }] : []),
  ];
  const advanceColumns: Column<AdvanceRow>[] = [
    { key: "code", header: "Advance", mobile: "title", cell: (a) => <Link href={`/accounting/advances/${a.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{a.code}</Link> },
    { key: "merchant", header: "Merchant", mobile: "subtitle", cell: (a) => a.merchant.name },
    { key: "orders", header: "Orders", align: "end", mobile: "meta", cell: (a) => <span className="tabular">{a._count.items}</span> },
    { key: "net", header: "Net payable", align: "end", mobile: "meta", cell: (a) => <CurrencyDisplay amount={a.netPayable} currency={a.currency} className="font-medium" /> },
    { key: "paid", header: "Paid", align: "end", cell: (a) => <CurrencyDisplay amount={a.paidAmount} currency={a.currency} muted /> },
    { key: "created", header: "Prepared", cell: (a) => <span className="text-muted">{formatDateTime(a.createdAt)} · {a.createdBy.name}</span> },
    { key: "status", header: "Status", mobile: "badge", cell: (a) => <Badge tone={ADVANCE_TONE[a.status]}>{a.status.toLowerCase().replaceAll("_", " ")}</Badge> },
  ];

  return (
    <PageBody>
      <PageHeader title="Merchant advances" description="Advances are prepared from warehouse-verified orders, per merchant and per currency (USD and LBP are never combined). Calculated, approved, partially paid and paid are separate states." />
      <PostingBanner enabled={postingEnabled()} compact />
      <LinkTabs
        id="advance-tabs"
        items={[
          { href: "/accounting/advances", label: "Eligible", active: view === "eligible", count: rows.length },
          { href: "/accounting/advances?view=open", label: "Drafts & unpaid", active: view === "open" },
          { href: "/accounting/advances?view=closed", label: "Paid & voided", active: view === "closed" },
        ]}
      />
      <div className="mt-4">
        {view === "eligible" ? (
          <DataTable rows={rows} columns={eligibleColumns} rowKey={(r) => r.key} basePath="/accounting/advances" searchParams={params} empty={<EmptyState icon={HandCoins} title="No verified orders awaiting an advance" />} />
        ) : (
          <DataTable rows={list} columns={advanceColumns} rowKey={(a) => a.id} rowHref={(a) => `/accounting/advances/${a.id}`} basePath="/accounting/advances" searchParams={params} empty={<EmptyState icon={HandCoins} title="No advances here" />} />
        )}
      </div>
    </PageBody>
  );
}
