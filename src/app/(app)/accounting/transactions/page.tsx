import { Receipt } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { formatDateTime, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { Badge } from "@/components/ui/primitives";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { CurrencyDisplay } from "@/components/app/currency";

export const metadata = { title: "Transactions" };

async function load(page: number) {
  const [rows, total] = await Promise.all([
    db.journalEntry.findMany({
      orderBy: { postedAt: "desc" },
      skip: (page - 1) * 25,
      take: 25,
      include: { postedBy: { select: { name: true } }, reversedBy: { select: { id: true } }, lines: { include: { account: { select: { name: true, code: true } } } } },
    }),
    db.journalEntry.count(),
  ]);
  return { rows, total };
}
type Row = Awaited<ReturnType<typeof load>>["rows"][number];

const columns: Column<Row>[] = [
  { key: "posted", header: "Posted", mobile: "meta", cell: (j) => <span className="whitespace-nowrap text-muted">{formatDateTime(j.postedAt)}</span> },
  {
    key: "type",
    header: "Journal",
    mobile: "title",
    cell: (j) => (
      <div>
        <div className="flex items-center gap-2 font-medium">
          {j.type}
          {j.reversesId && <Badge tone="warning">reversal</Badge>}
          {j.reversedBy && <Badge tone="neutral">reversed</Badge>}
        </div>
        <div className="text-[12px] text-muted">{j.memo}</div>
      </div>
    ),
  },
  {
    key: "lines",
    header: "Lines",
    mobile: "subtitle",
    cell: (j) => (
      <ul className="space-y-0.5 text-[12px]">
        {j.lines.map((l) => (
          <li key={l.id} className="flex justify-between gap-4">
            <span className="truncate text-muted">{l.account.name}</span>
            <CurrencyDisplay amount={l.amount} currency={l.currency} />
          </li>
        ))}
      </ul>
    ),
  },
  { key: "by", header: "Posted by", cell: (j) => j.postedBy.name },
  { key: "key", header: "Idempotency key", cell: (j) => <code className="font-mono text-[11.5px] text-subtle">{j.idempotencyKey}</code> },
];

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission("accounting.view");
  const params = await searchParams;
  const page = parsePage(sp(params, "page"));
  const { rows, total } = await load(page);
  return (
    <PageBody>
      <PageHeader title="Transactions" description="Append-only journal. Posted entries cannot be edited or deleted; corrections are reversal journals." />
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(j) => j.id}
        basePath="/accounting/transactions"
        searchParams={params}
        total={total}
        page={page}
        pageSize={25}
        empty={<EmptyState icon={Receipt} title="No journals posted yet" description="The ledger is live and tested, but no financial workflow posts to it until Phase 5. The development seed intentionally creates no financial entries." />}
      />
    </PageBody>
  );
}
