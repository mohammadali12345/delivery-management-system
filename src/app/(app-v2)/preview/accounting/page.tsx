import Link from "next/link";
import { ArrowRight, CircleAlert, Lock, ShieldCheck } from "lucide-react";
import { sumByCurrency, type Currency } from "@/domain/money";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { codCollected, codSeries, periodBounds } from "@/server/modules/dashboard/analytics";
import { eligibleSummary } from "@/server/modules/finance/advances";
import { postingEnabled } from "@/server/modules/finance/common";
import { settlementCandidates } from "@/server/modules/finance/settlements";
import { financeChecks, merchantBalances } from "@/server/modules/finance/statements";
import { cn } from "@/lib/utils";
import { CodChart } from "@/components/v2/charts";
import { plural, usdFirst } from "@/components/v2/format";
import { Money, Page, PageTitle, Panel, Stamp } from "@/components/v2/ui";

export const metadata = { title: "Accounting (preview)" };

type Ranked = { key: string; label: string; href?: string; amount: string; currency: Currency; note: string };

/** Ranked list with thin bars, one currency per list (bars compare within that currency only). */
function RankList({ rows, empty }: { rows: Ranked[]; empty: string }) {
  if (rows.length === 0) return <p className="py-6 text-center text-body text-subtle">{empty}</p>;
  const max = Math.max(...rows.map((r) => Math.abs(Number(r.amount))), 1);
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-body">{r.href ? <Link href={r.href} className="hover:text-primary">{r.label}</Link> : r.label}</span>
            <Money amount={r.amount} currency={r.currency} size="sm" />
          </div>
          <div className="mt-1.5 flex items-center gap-3">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3"><span className="block h-full rounded-full bg-primary" style={{ width: `${(Math.abs(Number(r.amount)) / max) * 100}%` }} /></span>
            <span className="wb-num w-24 shrink-0 text-end text-cap text-subtle">{r.note}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Two ranked lists side by side, USD then LBP: the currencies are never mixed. */
function ByCurrency({ rows, empty }: { rows: Ranked[]; empty: string }) {
  const cur = (["USD", "LBP"] as const).filter((c) => rows.some((r) => r.currency === c));
  if (cur.length === 0) return <p className="py-6 text-center text-body text-subtle">{empty}</p>;
  return (
    <div className="space-y-5">
      {cur.map((c) => (
        <div key={c}>
          <div className="mb-2 flex items-center gap-2 text-meta font-medium text-muted"><span className="wb-code text-subtle">{c}</span><span className="h-px flex-1 bg-border" /></div>
          <RankList rows={rows.filter((r) => r.currency === c).slice(0, 5)} empty={empty} />
        </div>
      ))}
    </div>
  );
}

export default async function PreviewAccounting() {
  await requirePermission("accounting.view");
  const { from } = periodBounds("30d");
  const [checks, journals, drafts, unpaid, pendingAdj, openSettlements, eligible, drivers, balances, adjustmentPending, cod, codTotals] = await Promise.all([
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
    codSeries(from, "day"),
    codCollected(from),
  ]);
  const merchants = await db.merchant.findMany({ where: { id: { in: eligible.map((e) => e.merchantId) } }, select: { id: true, name: true } });
  const enabled = postingEnabled();

  // Same totals as the current Accounting page (sumByCurrency over the same rows).
  const eligibleTotals = usdFirst([...sumByCurrency(eligible, (e) => ({ amount: e.net.amount, currency: e.currency })).values()]);
  const unsettled = drivers.flatMap((d) => d.unsettled);
  const unsettledTotals = usdFirst([...sumByCurrency(unsettled, (u) => ({ amount: u.amount.amount, currency: u.currency })).values()]);
  const owedTotals = usdFirst([...sumByCurrency(balances, (b) => ({ amount: b.owed.amount, currency: b.currency })).values()]);
  const eligibleCount = eligible.reduce((a, e) => a + e.count, 0);
  const unsettledCount = unsettled.reduce((a, u) => a + u.count, 0);

  const driverRows: Ranked[] = drivers
    .flatMap((d) => d.unsettled.map((u) => ({ key: `${d.id}-${u.currency}`, label: d.name, href: `/drivers/${d.id}`, amount: u.amount.toStorage(), currency: u.currency, note: plural(u.count, "delivery", "deliveries") })))
    .sort((a, b) => Number(b.amount) - Number(a.amount));
  const merchantRows: Ranked[] = eligible
    .map((e) => ({ key: `${e.merchantId}-${e.currency}`, label: merchants.find((m) => m.id === e.merchantId)?.name ?? "Merchant", href: `/merchants/${e.merchantId}`, amount: e.net.toStorage(), currency: e.currency, note: plural(e.count, "order") }))
    .sort((a, b) => Number(b.amount) - Number(a.amount));

  const positions = [
    { title: "Verified, not yet advanced", text: "Eligible orders: COD minus delivery fees, before offsets", totals: eligibleTotals, count: plural(eligibleCount, "order"), foot: "Indicative until the fee rule (question #2) is confirmed", href: "/accounting/advances" },
    { title: "Cash held by drivers", text: "Collected on delivery, not yet settled", totals: unsettledTotals, count: plural(unsettledCount, "delivery", "deliveries"), foot: "Amounts drivers recorded as received", href: "/accounting/settlements" },
    { title: "Owed to merchants", text: "From the ledger: approved advances not yet paid, net of adjustments", totals: owedTotals, count: "All merchants", foot: journals ? "From posted journals" : "Nothing posted yet", href: "/accounting/transactions" },
  ];

  const queue = [
    { label: "Draft advances", n: drafts, href: "/accounting/advances", tone: "neutral" as const },
    { label: "Approved, not fully paid", n: unpaid, href: "/accounting/advances", tone: "warn" as const },
    { label: "Adjustments to approve", n: pendingAdj, href: "/accounting/adjustments", tone: "warn" as const, note: adjustmentPending ? `${adjustmentPending} cancelled after advance` : undefined },
    { label: "Open driver settlements", n: openSettlements, href: "/accounting/settlements", tone: "neutral" as const },
    { label: "Posted journals", n: journals, href: "/accounting/transactions", tone: "neutral" as const },
  ];
  const failing = checks.checks.filter((c) => !c.ok).length;

  const sections = [
    { href: "/accounting/advances", title: "Merchant advances", text: "Prepare drafts from verified orders, approve, record payments" },
    { href: "/accounting/settlements", title: "Driver settlements", text: "Expected cash per driver against cash handed over" },
    { href: "/accounting/adjustments", title: "Adjustments", text: "Charges and credits to merchants, approved separately" },
    { href: "/accounting/transactions", title: "Transactions", text: "Every posted journal and its reversals" },
  ];

  return (
    <Page>
      <PageTitle eyebrow="Finance" title="Accounting" subtitle="Balances come from posted journals, never from order statuses. USD and LBP are kept apart everywhere." />

      {/* Posting state: the most important fact on this screen */}
      {enabled ? (
        <div className="wb-card mb-5 flex items-start gap-3 px-4 py-3 text-body text-success-fg" style={{ boxShadow: "inset 3px 0 0 var(--status-good), var(--shadow-xs)" }}>
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>Posting is enabled. Approvals, payments and settlements post to the ledger.</span>
        </div>
      ) : (
        <div className="wb-card mb-5 flex items-start gap-3 bg-warning-soft px-4 py-3 text-body text-warning-fg" style={{ boxShadow: "inset 3px 0 0 var(--status-warning), var(--shadow-xs)" }}>
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <span className="font-semibold">Posting money is switched off.</span> Drafts, settlement preparation and adjustment requests work and show indicative figures based on the proposed rules. Approving or paying advances, confirming settlements and approving adjustments stay disabled until the business confirms the financial policies.
          </span>
        </div>
      )}

      {/* Money positions: the figures this screen exists for */}
      <section className="wb-card wb-raised overflow-hidden" aria-label="Money positions">
        <div className="grid gap-px bg-[var(--border)] lg:grid-cols-3">
          {positions.map((p) => (
            <div key={p.title} className="flex flex-col bg-[var(--surface)] px-4 py-4 sm:px-6 sm:py-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-ui font-semibold">{p.title}</h2>
                  <p className="mt-0.5 text-meta text-muted">{p.text}</p>
                </div>
                <Link href={p.href} className="grid size-7 shrink-0 place-items-center rounded-[var(--r-md)] text-subtle transition-colors hover:bg-surface-3 hover:text-fg" aria-label={`Open ${p.title}`}><ArrowRight className="size-4 rtl-flip" /></Link>
              </div>
              <div className="mt-4 flex-1 space-y-1.5">
                {p.totals.length ? p.totals.map((t) => <div key={t.currency}><Money amount={t.toStorage()} currency={t.currency} size="lg" /></div>) : <div className="text-h3 font-medium text-subtle">Nothing</div>}
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-meta">
                <span className="wb-num text-muted">{p.count}</span>
                <span className="text-subtle">{p.foot}</span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3 [&>*]:min-w-0">
        <Panel className="xl:col-span-2" title="COD collected" description="Cash drivers recorded on delivery, per day, last 30 days; one currency at a time">
          <CodChart data={cod} grain="day" totals={codTotals} height={200} />
        </Panel>
        <Panel title="Work queue" description="What is waiting for accounting" bodyClassName="px-0 sm:px-0 pb-1 sm:pb-1">
          <ul className="divide-y divide-border">
            {queue.map((q) => (
              <li key={q.label}>
                <Link href={q.href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2 sm:px-5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-body">{q.label}</span>
                    {q.note && <span className="block text-meta text-warning-fg">{q.note}</span>}
                  </span>
                  <span className={cn("wb-num text-lead font-semibold", q.n === 0 ? "text-subtle" : q.tone === "warn" ? "text-warning-fg" : "text-fg")}>{q.n}</span>
                  <ArrowRight className="size-3.5 shrink-0 text-subtle rtl-flip" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
        <Panel title="Cash held by drivers" description="Unsettled COD per driver, top 5" action={<Link href="/accounting/settlements" className="inline-flex items-center gap-1 text-meta font-medium text-muted hover:text-fg">Settlements <ArrowRight className="size-3.5 rtl-flip" /></Link>}>
          <ByCurrency rows={driverRows} empty="No cash waiting for settlement" />
        </Panel>
        <Panel title="Awaiting advance" description="Net per merchant, top 5" action={<Link href="/accounting/advances" className="inline-flex items-center gap-1 text-meta font-medium text-muted hover:text-fg">Advances <ArrowRight className="size-3.5 rtl-flip" /></Link>}>
          <ByCurrency rows={merchantRows} empty="No eligible orders" />
        </Panel>
        <Panel
          className="lg:col-span-2 xl:col-span-1"
          title="Reconciliation checks"
          description="Run on every page load. A failure is reported, never corrected automatically."
          action={failing ? <Stamp tone="bad" icon={CircleAlert}>{plural(failing, "failure")}</Stamp> : <Stamp tone="good" icon={ShieldCheck}>All pass</Stamp>}
          bodyClassName="px-0 sm:px-0 pb-1 sm:pb-1"
        >
          <ul className="divide-y divide-border">
            {checks.checks.map((c) => (
              <li key={c.key} className="flex items-start gap-3 px-4 py-2.5 text-body sm:px-5">
                {c.ok ? <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Pass" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Fail" />}
                <span className={c.ok ? "text-fg" : "text-danger-fg"}>{c.label}{!c.ok && c.detail ? `: ${c.detail}` : ""}</span>
              </li>
            ))}
            <li className="px-4 py-2.5 text-meta text-muted sm:px-5">
              <span className="font-medium text-fg">Ledger lines</span>{" "}
              {checks.ledger.length ? usdFirst(checks.ledger).map((l) => <span key={l.currency} className="wb-num ms-2"><span className="wb-code text-subtle">{l.currency}</span> {l.lines} lines, sum {l.total}</span>) : "none yet"}
            </li>
          </ul>
        </Panel>
      </div>

      <nav aria-label="Accounting sections" className="wb-card mt-5 overflow-hidden">
        <ul className="grid gap-px bg-[var(--border)] sm:grid-cols-2 xl:grid-cols-4">
          {sections.map((s) => (
            <li key={s.href} className="bg-[var(--surface)]">
              <Link href={s.href} className="group flex h-full items-start justify-between gap-3 px-4 py-4 transition-colors hover:bg-surface-2 sm:px-5">
                <span>
                  <span className="block text-body font-semibold">{s.title}</span>
                  <span className="mt-0.5 block text-meta text-muted">{s.text}</span>
                </span>
                <ArrowRight className="mt-0.5 size-4 shrink-0 text-subtle transition-colors group-hover:text-fg rtl-flip" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </Page>
  );
}
