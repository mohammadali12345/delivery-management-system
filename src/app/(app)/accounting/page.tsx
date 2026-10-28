import Link from "next/link";
import { ArrowRight, BookOpenCheck, CircleCheck, HandCoins, Receipt, Scale, ShieldCheck, Wallet } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { ledgerIntegrity } from "@/server/ledger/ledger";
import { toDecimal } from "@/domain/money";
import { Card, CardHeader } from "@/components/ui/primitives";
import { EmptyState, PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { FinancialSummaryCard } from "@/components/app/currency";
import { StatCard } from "@/components/app/stat-card";

export const metadata = { title: "Accounting" };

export default async function AccountingPage() {
  await requirePermission("accounting.view");
  const [integrity, journals, accounts, eligible, codHeld] = await Promise.all([
    ledgerIntegrity(),
    db.journalEntry.count(),
    db.account.count(),
    db.order.groupBy({ by: ["currency"], where: { merchantFinStatus: "ELIGIBLE", status: { not: "CANCELLED" } }, _sum: { codAmount: true, deliveryFee: true }, _count: true }),
    db.order.groupBy({ by: ["currency"], where: { codStatus: "HELD_BY_DRIVER" }, _sum: { codAmount: true }, _count: true }),
  ]);
  const balanced = integrity.every((r) => r.balanced);

  const sections = [
    { href: "/accounting/advances", icon: HandCoins, title: "Merchant advances", text: "Calculate, approve and pay advances on verified orders.", phase: 5 },
    { href: "/accounting/settlements", icon: Wallet, title: "Driver settlements", text: "Reconcile cash handed over at the end of each shift.", phase: 5 },
    { href: "/accounting/transactions", icon: Receipt, title: "Transactions", text: "Browse every posted journal and its reversals.", phase: 1 },
  ];

  return (
    <PageBody>
      <PageHeader title="Accounting" description="Ledger-based finance. Balances are always computed from posted journals — never from order statuses." />
      <PreviewBanner phase={5}>
        The double-entry ledger engine is built and tested. Advance, adjustment and settlement workflows are not enabled yet because the return-fee, offset, FX and shortage policies (open questions #1–#8) are still awaiting confirmation.
      </PreviewBanner>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard index={0} label="Posted journals" value={journals} icon={BookOpenCheck} tone="primary" href="/accounting/transactions" />
        <StatCard index={1} label="Ledger accounts" value={accounts} icon={Scale} tone="info" />
        <StatCard index={2} label="Ledger integrity" display={balanced ? "Balanced" : "Mismatch"} icon={balanced ? ShieldCheck : Scale} tone={balanced ? "success" : "danger"} hint="Σ lines per currency = 0" />
        <StatCard index={3} label="Approved advances" value={0} icon={CircleCheck} tone="neutral" hint="Available from Phase 5" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <FinancialSummaryCard
          title="Verified, not yet advanced"
          description="Operational projection from warehouse-verified orders"
          rows={eligible.map((e) => ({
            label: `${e._count} orders · ${e.currency}`,
            totals: [{ currency: e.currency, amount: toDecimal(e._sum.codAmount?.toString() ?? "0").minus(toDecimal(e._sum.deliveryFee?.toString() ?? "0")).toFixed(2) }],
            hint: "COD − delivery fees, before any offsets",
          }))}
          footer="Not an advance calculation. Offsets and approvals apply in Phase 5."
        />
        <FinancialSummaryCard
          title="COD collected by drivers"
          description="Delivered orders whose cash has not been reconciled"
          rows={codHeld.map((c) => ({ label: `${c._count} orders · ${c.currency}`, totals: [{ currency: c.currency, amount: c._sum.codAmount?.toFixed(2) ?? "0" }] }))}
          footer="Driver settlements will reconcile these amounts in Phase 5."
        />
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {sections.map((s) => (
          <Link key={s.href} href={s.href} className="group">
            <Card className="h-full p-4 transition-[border-color,box-shadow,transform] duration-200 group-hover:-translate-y-px group-hover:border-border-strong group-hover:shadow-md">
              <div className="flex items-center justify-between">
                <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary"><s.icon className="size-4" /></span>
                <ArrowRight className="size-4 text-subtle transition-transform group-hover:translate-x-0.5 rtl-flip" />
              </div>
              <div className="mt-3 text-[14px] font-semibold">{s.title}</div>
              <p className="mt-1 text-[12.5px] text-muted">{s.text}</p>
              {s.phase > 1 && <span className="mt-3 inline-block rounded-full border border-dashed border-border-strong px-2 py-0.5 text-[11px] text-muted">Workflow · Phase {s.phase}</span>}
            </Card>
          </Link>
        ))}
      </div>

      {integrity.length === 0 && (
        <Card className="mt-4">
          <CardHeader title="Ledger" />
          <EmptyState compact icon={BookOpenCheck} title="No journals posted yet" description="The development seed deliberately posts no financial entries. Journals will appear as advances and settlements are approved." />
        </Card>
      )}
    </PageBody>
  );
}
