import Link from "next/link";
import { ArrowRight, BookOpenCheck, CircleAlert, CircleCheck, FileClock, HandCoins, Receipt, Scale, ShieldCheck, Wallet } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { eligibleSummary } from "@/server/modules/finance/advances";
import { postingEnabled } from "@/server/modules/finance/common";
import { settlementCandidates } from "@/server/modules/finance/settlements";
import { financeChecks, merchantBalances } from "@/server/modules/finance/statements";
import { sumByCurrency } from "@/domain/money";
import { Card, CardHeader } from "@/components/ui/primitives";
import { PageBody, PageHeader } from "@/components/app/page";
import { FinancialSummaryCard } from "@/components/app/currency";
import { StatCard } from "@/components/app/stat-card";
import { PostingBanner } from "@/components/app/posting-banner";

export const metadata = { title: "Accounting" };

export default async function AccountingPage() {
  await requirePermission("accounting.view");
  const [checks, journals, drafts, unpaid, pendingAdj, openSettlements, eligible, drivers, balances, adjustmentPending] = await Promise.all([
    financeChecks(),
    db.journalEntry.count(),
    db.merchantAdvance.count({ where: { status: "DRAFT" } }),
    db.merchantAdvance.count({ where: { status: { in: ["APPROVED", "PARTIALLY_PAID"] } } }),
    db.financialAdjustment.count({ where: { status: "PENDING_APPROVAL" } }),
    db.driverSettlement.count({ where: { status: "OPEN" } }),
    eligibleSummary(),
    settlementCandidates(),
    merchantBalances(),
    db.order.count({ where: { merchantFinStatus: "ADJUSTMENT_PENDING" } }),
  ]);
  const enabled = postingEnabled();
  const eligibleTotals = [...sumByCurrency(eligible, (e) => ({ amount: e.net.amount, currency: e.currency })).values()];
  const unsettled = drivers.flatMap((d) => d.unsettled);
  const unsettledTotals = [...sumByCurrency(unsettled, (u) => ({ amount: u.amount.amount, currency: u.currency })).values()];
  const owedTotals = [...sumByCurrency(balances, (b) => ({ amount: b.owed.amount, currency: b.currency })).values()];

  const sections = [
    { href: "/accounting/advances", icon: HandCoins, title: "Merchant advances", text: "Prepare drafts from verified orders, approve, record payments." },
    { href: "/accounting/settlements", icon: Wallet, title: "Driver settlements", text: "Expected cash per driver versus cash handed over." },
    { href: "/accounting/adjustments", icon: FileClock, title: "Adjustments", text: "Charges and credits to merchants, with separate approval." },
    { href: "/accounting/transactions", icon: Receipt, title: "Transactions", text: "Every posted journal and its reversals." },
  ];

  return (
    <PageBody>
      <PageHeader title="Accounting" description="Ledger-based finance. Balances are always computed from posted journals — never from order statuses." />
      <PostingBanner enabled={enabled} compact />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard index={0} label="Draft advances" value={drafts} icon={HandCoins} tone="primary" href="/accounting/advances" />
        <StatCard index={1} label="Approved, not fully paid" value={unpaid} icon={CircleCheck} tone={unpaid ? "warning" : "neutral"} href="/accounting/advances" />
        <StatCard index={2} label="Adjustments to approve" value={pendingAdj} icon={FileClock} tone={pendingAdj ? "warning" : "neutral"} href="/accounting/adjustments" hint={`${adjustmentPending} cancelled after advance`} />
        <StatCard index={3} label="Open settlements" value={openSettlements} icon={Wallet} tone="info" href="/accounting/settlements" />
        <StatCard index={4} label="Posted journals" value={journals} icon={BookOpenCheck} tone="neutral" href="/accounting/transactions" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <FinancialSummaryCard
          title="Verified, not yet advanced"
          description="Eligible orders: COD − delivery fees, before offsets"
          rows={eligibleTotals.length ? [{ label: `${eligible.reduce((a, e) => a + e.count, 0)} orders`, totals: eligibleTotals.map((t) => ({ currency: t.currency, amount: t.toStorage() })) }] : []}
          footer="Indicative until the fee rule (question #2) is confirmed."
        />
        <FinancialSummaryCard
          title="Cash held by drivers"
          description="Collected on delivery, not yet settled"
          rows={unsettledTotals.length ? [{ label: `${unsettled.reduce((a, u) => a + u.count, 0)} deliveries`, totals: unsettledTotals.map((t) => ({ currency: t.currency, amount: t.toStorage() })) }] : []}
          footer="Amounts drivers recorded as received."
        />
        <FinancialSummaryCard
          title="Owed to merchants (ledger)"
          description="Approved advances not yet paid, net of adjustments"
          rows={owedTotals.length ? [{ label: "All merchants", totals: owedTotals.map((t) => ({ currency: t.currency, amount: t.toStorage() })) }] : []}
          footer={journals ? "From posted journals." : "Nothing posted yet."}
        />
      </div>

      <Card className="mt-4">
        <CardHeader title="Reconciliation checks" description="Run on every page load. A failure is reported, never corrected automatically." />
        <ul className="divide-y divide-border">
          {checks.checks.map((c) => (
            <li key={c.key} className="flex items-start gap-2.5 px-4 py-2.5 text-[13px]">
              {c.ok ? <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" />}
              <span className={c.ok ? "" : "text-danger-fg"}>{c.label}{!c.ok && c.detail ? ` — ${c.detail}` : ""}</span>
            </li>
          ))}
          <li className="flex items-start gap-2.5 px-4 py-2.5 text-[13px] text-muted">
            <Scale className="mt-0.5 size-4 shrink-0" />
            Ledger lines: {checks.ledger.length ? checks.ledger.map((l) => `${l.currency} ${l.lines} lines, Σ = ${l.total}`).join(" · ") : "none yet"}
          </li>
        </ul>
      </Card>

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {sections.map((s) => (
          <Link key={s.href} href={s.href} className="group">
            <Card className="h-full p-4 transition-[border-color,box-shadow,transform] duration-200 group-hover:-translate-y-px group-hover:border-border-strong group-hover:shadow-md">
              <div className="flex items-center justify-between">
                <span className="grid size-9 place-items-center rounded-lg bg-primary-soft text-primary"><s.icon className="size-4" /></span>
                <ArrowRight className="size-4 text-subtle transition-transform group-hover:translate-x-0.5 rtl-flip" />
              </div>
              <div className="mt-3 text-[14px] font-semibold">{s.title}</div>
              <p className="mt-1 text-[12.5px] text-muted">{s.text}</p>
            </Card>
          </Link>
        ))}
      </div>
    </PageBody>
  );
}
