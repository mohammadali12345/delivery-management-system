import Link from "next/link";
import { TriangleAlert, Wallet } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { postingEnabled } from "@/server/modules/finance/common";
import { listSettlements, type SettlementRow } from "@/server/modules/finance/queries";
import { settlementCandidates } from "@/server/modules/finance/settlements";
import { driverBalances } from "@/server/modules/finance/statements";
import { financePolicy } from "@/server/modules/finance/common";
import { db } from "@/server/db";
import { BalancePaymentButton } from "../balance-payment";
import { humanize, SETTLEMENT_TONE } from "@/lib/labels";
import { formatDateTime, sp, type SearchParams } from "@/lib/utils";
import { Badge, Card } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/tabs";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { CurrencyDisplay } from "@/components/app/currency";
import { PostingBanner } from "@/components/app/posting-banner";
import { PrepareSettlementButton } from "../finance-buttons";

export const metadata = { title: "Driver settlements" };

export default async function SettlementsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("accounting.view");
  const canPrepare = hasPermission(actor.role, "accounting.settlements");
  const params = await searchParams;
  const view = sp(params, "view") === "history" ? "history" : "cash";
  const [candidates, history, balances] = await Promise.all([
    settlementCandidates(),
    view === "history" ? listSettlements({ status: ["CONFIRMED", "VOIDED"] }) : listSettlements({ status: ["OPEN"] }),
    driverBalances(),
  ]);

  // Drivers who carry a balance (e.g. a shortage) but hold no cash right now still need a card.
  const debtorIds = balances.filter((b) => !b.owes.isZero() && !candidates.some((c) => c.id === b.driverId)).map((b) => b.driverId);
  if (view === "cash" && debtorIds.length) {
    const extra = await db.user.findMany({ where: { id: { in: [...new Set(debtorIds)] } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    candidates.push(...extra.map((d) => ({ ...d, unsettled: [], discrepancies: 0, returnsHeld: 0, open: [] })));
  }

  const historyColumns: Column<SettlementRow>[] = [
    { key: "code", header: "Settlement", mobile: "title", cell: (s) => <Link href={`/accounting/settlements/${s.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{s.code}</Link> },
    { key: "driver", header: "Driver", mobile: "subtitle", cell: (s) => s.driver.name },
    { key: "count", header: "Deliveries", align: "end", cell: (s) => <span className="tabular">{s._count.items}</span> },
    { key: "expected", header: "Expected", align: "end", mobile: "meta", cell: (s) => <CurrencyDisplay amount={s.expectedAmount} currency={s.currency} /> },
    { key: "received", header: "Received", align: "end", mobile: "meta", cell: (s) => (s.receivedAmount ? <CurrencyDisplay amount={s.receivedAmount} currency={s.currency} /> : <span className="text-subtle">—</span>) },
    { key: "diff", header: "Difference", align: "end", cell: (s) => (s.difference && !s.difference.isZero() ? <CurrencyDisplay amount={s.difference} currency={s.currency} className="font-medium text-danger-fg" /> : <span className="text-subtle">—</span>) },
    { key: "when", header: "Date", cell: (s) => <span className="text-muted">{formatDateTime(s.confirmedAt ?? s.createdAt)}</span> },
    { key: "status", header: "Status", mobile: "badge", cell: (s) => <Badge tone={SETTLEMENT_TONE[s.status]}>{humanize(s.status)}</Badge> },
  ];

  return (
    <PageBody>
      <PageHeader title="Driver settlements" description="Cash the drivers recorded on delivery versus the cash they hand over, per currency. A difference must be explained; a shortage is never dropped silently." />
      <PostingBanner enabled={postingEnabled()} compact />
      <LinkTabs id="settlement-tabs" items={[{ href: "/accounting/settlements", label: "Cash to settle", active: view === "cash" }, { href: "/accounting/settlements?view=history", label: "History", active: view === "history" }]} />
      <div className="mt-4">
        {view === "cash" ? (
          candidates.length ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {candidates.map((d) => {
                const owes = balances.filter((b) => b.driverId === d.id && !b.owes.isZero());
                return (
                  <Card key={d.id} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/drivers/${d.id}`} className="text-[15px] font-semibold hover:text-primary">{d.name}</Link>
                      {d.returnsHeld > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-medium text-danger-fg"><TriangleAlert className="size-3" />{d.returnsHeld} return{d.returnsHeld > 1 ? "s" : ""} not back</span>}
                    </div>
                    <ul className="mt-3 space-y-2">
                      {(["USD", "LBP"] as const).map((cur) => {
                        const u = d.unsettled.find((x) => x.currency === cur);
                        const open = d.open.find((o) => o.currency === cur);
                        if (!u && !open) return null;
                        return (
                          <li key={cur} className="flex items-center justify-between gap-2 text-[13px]">
                            <span>
                              <CurrencyDisplay amount={open ? open.expectedAmount : u!.amount.amount} currency={cur} className="font-semibold" />
                              <span className="ms-1.5 text-[12px] text-muted">{open ? `in ${open.code}` : `${u!.count} ${u!.count === 1 ? "delivery" : "deliveries"}`}</span>
                            </span>
                            {canPrepare && <PrepareSettlementButton driverId={d.id} currency={cur} existingId={open?.id} />}
                          </li>
                        );
                      })}
                    </ul>
                    {d.discrepancies > 0 && <p className="mt-2 text-[12px] text-warning-fg">{d.discrepancies} {d.discrepancies === 1 ? "delivery" : "deliveries"} with a COD difference</p>}
                    {owes.length > 0 && <p className="mt-1 text-[12px] text-danger-fg">Carried balance: {owes.map((o) => o.owes.format()).join(" + ")}</p>}
                    {canPrepare && owes.filter((o) => !o.owes.isNegative()).map((o) => (
                      <div key={o.currency} className="mt-2"><BalancePaymentButton kind="DRIVER_REPAYMENT" partyId={d.id} partyName={d.name} currency={o.currency} limit={o.owes.toStorage()} methods={financePolicy().paymentMethods} enabled={postingEnabled()} /></div>
                    ))}
                  </Card>
                );
              })}
            </div>
          ) : (
            <EmptyState icon={Wallet} title="No cash waiting to be settled" />
          )
        ) : (
          <DataTable rows={history} columns={historyColumns} rowKey={(s) => s.id} rowHref={(s) => `/accounting/settlements/${s.id}`} basePath="/accounting/settlements" searchParams={params} empty={<EmptyState icon={Wallet} title="No settlements yet" />} />
        )}
      </div>
    </PageBody>
  );
}
