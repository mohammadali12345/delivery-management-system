import Link from "next/link";
import { Calculator, HandCoins } from "lucide-react";
import { toDecimal } from "@/domain/money";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import type { SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/overlays";
import { EmptyState, PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { CurrencyDisplay } from "@/components/app/currency";

export const metadata = { title: "Merchant advances" };

type Row = { key: string; merchantId: string; name: string; code: string; currency: "USD" | "LBP"; count: number; cod: string; fees: string; net: string };

const columns: Column<Row>[] = [
  { key: "merchant", header: "Merchant", mobile: "title", cell: (r) => <Link href={`/merchants/${r.merchantId}?tab=finance`} className="font-medium hover:text-primary">{r.name}</Link> },
  { key: "currency", header: "Currency", mobile: "badge", cell: (r) => <span className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[11.5px]">{r.currency}</span> },
  { key: "count", header: "Verified orders", align: "end", mobile: "meta", cell: (r) => <span className="tabular">{r.count}</span> },
  { key: "cod", header: "COD total", align: "end", mobile: "meta", cell: (r) => <CurrencyDisplay amount={r.cod} currency={r.currency} /> },
  { key: "fees", header: "Delivery fees", align: "end", cell: (r) => <CurrencyDisplay amount={`-${r.fees}`} currency={r.currency} muted /> },
  { key: "offsets", header: "Offsets", align: "end", cell: () => <Tip content="Offsets of approved adjustments depend on policy confirmation"><span className="text-subtle">pending policy</span></Tip> },
  { key: "net", header: "Before offsets", align: "end", mobile: "meta", cell: (r) => <CurrencyDisplay amount={r.net} currency={r.currency} className="font-semibold" /> },
  {
    key: "action",
    header: "",
    align: "end",
    cell: () => (
      <Tip content="Advance calculation & approval arrive in Phase 5">
        <span><Button size="sm" variant="secondary" disabled><Calculator /> Calculate</Button></span>
      </Tip>
    ),
  },
];

export default async function AdvancesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission("accounting.view");
  const params = await searchParams;
  const groups = await db.order.groupBy({ by: ["merchantId", "currency"], where: { merchantFinStatus: "ELIGIBLE", status: { not: "CANCELLED" } }, _sum: { codAmount: true, deliveryFee: true }, _count: true });
  const merchants = await db.merchant.findMany({ where: { id: { in: groups.map((g) => g.merchantId) } }, select: { id: true, name: true, code: true } });
  const rows: Row[] = groups
    .map((g) => {
      const m = merchants.find((x) => x.id === g.merchantId)!;
      const cod = toDecimal(g._sum.codAmount?.toString() ?? "0");
      const fees = toDecimal(g._sum.deliveryFee?.toString() ?? "0");
      return { key: `${g.merchantId}-${g.currency}`, merchantId: m.id, name: m.name, code: m.code, currency: g.currency, count: g._count, cod: cod.toFixed(2), fees: fees.toFixed(2), net: cod.minus(fees).toFixed(2) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <PageBody>
      <PageHeader title="Merchant advances" description="Advances are paid on warehouse-verified orders before delivery, minus delivery fees and approved offsets." />
      <PreviewBanner phase={5}>
        Figures below are computed from real verified orders, per merchant and per currency (USD and LBP never combined). They are not advances: calculation, approval and payment — and the offset rules — wait for confirmation of open questions #1–#6.
      </PreviewBanner>
      <DataTable rows={rows} columns={columns} rowKey={(r) => r.key} basePath="/accounting/advances" searchParams={params} empty={<EmptyState icon={HandCoins} title="No verified orders awaiting an advance" />} />
      <p className="mt-3 text-[12px] text-muted">Advance lifecycle: Calculated → Approved (posts the journal) → Partially paid → Paid. Each state is recorded separately; nothing is marked paid because it was calculated or approved.</p>
    </PageBody>
  );
}
