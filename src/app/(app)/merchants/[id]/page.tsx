import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BookOpenCheck, CircleCheck, Clock, Mail, MapPin, Package, Pencil, Phone, Undo2 } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { tryNormalizePhone } from "@/domain/phone";
import { waLink, WA_TEMPLATES } from "@/domain/whatsapp";
import { WhatsAppButton, type WaTarget } from "@/components/app/whatsapp";
import { getCompany } from "@/server/modules/settings/service";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { merchantFinancials } from "@/server/modules/merchants/service";
import { listOrders } from "@/server/modules/orders/queries";
import { formatDate, sp, type SearchParams } from "@/lib/utils";
import { parsePage } from "@/lib/url";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { LinkTabs } from "@/components/ui/tabs";
import { DefinitionList, EmptyState, PageBody, PageHeader, DecisionPendingBadge } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { CurrencyDisplay, FinancialSummaryCard } from "@/components/app/currency";
import { MerchantStatement } from "@/components/app/merchant-statement";
import { listAdvances } from "@/server/modules/finance/queries";
import { balanceLimit } from "@/server/modules/finance/balances";
import { financePolicy, postingEnabled } from "@/server/modules/finance/common";
import { BalancePaymentButton } from "@/app/(app)/accounting/balance-payment";
import { ADVANCE_TONE, humanize } from "@/lib/labels";
import { OrderTable } from "@/components/app/order-table";
import { FilterSelect, SearchInput } from "@/components/app/table-client";
import { ORDER_STATUS } from "@/components/app/status";

export const metadata = { title: "Merchant" };

export default async function MerchantPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("merchants.view");
  const { id } = await params;
  const qs = await searchParams;
  const tab = sp(qs, "tab") ?? "overview";
  // Merchant money (ledger, statement, eligible COD, advances, payouts) is for finance roles only.
  const canFinance = hasPermission(actor.role, "accounting.view");
  if (tab === "finance" && !canFinance) redirect("/unauthorized?need=accounting.view");

  const merchant = await db.merchant.findUnique({ where: { id }, include: { zone: true, users: { select: { id: true, name: true, email: true, isActive: true } } } });
  if (!merchant) notFound();

  const [returnsReady, company] = await Promise.all([
    db.order.count({ where: { merchantId: id, status: "CANCELLED", custody: "AT_WAREHOUSE", returnStage: { in: ["RECEIVED_AT_WAREHOUSE", "READY_FOR_MERCHANT"] } } }),
    getCompany(),
  ]);
  const [byStatus, fin, advances] = await Promise.all([
    db.order.groupBy({ by: ["status"], where: { merchantId: id }, _count: true }),
    tab === "finance" ? merchantFinancials(actor, id) : Promise.resolve(null),
    tab === "finance" ? listAdvances({ merchantId: id, take: 20 }) : Promise.resolve([]),
  ]);
  const canPay = tab === "finance" && hasPermission(actor.role, "accounting.advances");
  const curs = fin?.ledgerBalances.map((b) => b.currency) ?? [];
  const limits = canPay
    ? await Promise.all(curs.flatMap((cur) => (["MERCHANT_REPAYMENT", "MERCHANT_PAYOUT"] as const).map(async (kind) => ({ kind, cur, limit: (await balanceLimit(db, kind, id, cur)).limit }))))
    : [];
  const payable = limits.filter((l) => !l.limit.isZero());
  const c = (s: string[]) => byStatus.filter((r) => s.includes(r.status)).reduce((a, r) => a + r._count, 0);
  const total = byStatus.reduce((a, r) => a + r._count, 0);
  const base = `/merchants/${id}`;
  const page = parsePage(sp(qs, "page"));

  return (
    <PageBody>
      <PageHeader
        title={merchant.name}
        meta={
          <>
            <span className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[11.5px] text-muted">{merchant.code}</span>
            <Badge tone={merchant.status === "ACTIVE" ? "success" : merchant.status === "PAUSED" ? "warning" : "neutral"}>{merchant.status.toLowerCase()}</Badge>
          </>
        }
        description={`Merchant since ${formatDate(merchant.createdAt)} · default currency ${merchant.defaultCurrency}`}
        actions={
          <>
            <WhatsAppButton
              entity={{ type: "Merchant", id: merchant.id }}
              targets={[
                ...(returnsReady ? [{ label: `Returns ready (${returnsReady})`, href: waLink(merchant.phone, WA_TEMPLATES.merchantReturnsReady(merchant.name, returnsReady, company.name)), template: "merchantReturnsReady" }] : []),
                { label: "Chat", href: waLink(merchant.phone), template: "merchantChat" },
              ].filter((t): t is WaTarget => !!t.href)}
            />
            {hasPermission(actor.role, "merchants.manage") && (
              <Button asChild variant="secondary">
                <Link href={`${base}/edit`}><Pencil /> Edit</Link>
              </Button>
            )}
          </>
        }
      />

      <LinkTabs
        id="merchant"
        items={[
          { href: base, label: "Overview", active: tab === "overview" },
          { href: `${base}?tab=orders`, label: "Orders", active: tab === "orders", count: total },
          ...(canFinance ? [{ href: `${base}?tab=finance`, label: "Financial overview", active: tab === "finance" }] : []),
        ]}
      />

      {tab === "overview" && (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatCard index={0} label="All orders" value={total} icon={Package} tone="primary" />
              <StatCard index={1} label="In progress" value={c(["REGISTERED", "PICKED_UP", "IN_WAREHOUSE", "OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"])} icon={Clock} tone="warning" />
              <StatCard index={2} label="Delivered" value={c(["DELIVERED"])} icon={CircleCheck} tone="success" />
              <StatCard index={3} label="Cancelled" value={c(["CANCELLED"])} icon={Undo2} tone="danger" />
            </div>
            <Card>
              <CardHeader title="Contact" />
              <div className="p-4">
                <DefinitionList
                  items={[
                    { label: "Contact person", value: merchant.contactName },
                    { label: "Phone", value: <a href={`tel:${merchant.phone}`} className="inline-flex items-center gap-1 hover:text-primary"><Phone className="size-3.5" />{tryNormalizePhone(merchant.phone)?.display ?? merchant.phone}</a> },
                    { label: "Email", value: merchant.email ? <a href={`mailto:${merchant.email}`} className="inline-flex items-center gap-1 hover:text-primary"><Mail className="size-3.5" />{merchant.email}</a> : null },
                    { label: "Pickup address", value: merchant.address ? <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{merchant.address}</span> : null },
                    { label: "Area", value: merchant.zone?.name },
                    { label: "Notes", value: merchant.notes },
                  ]}
                />
              </div>
            </Card>
          </div>
          <div className="space-y-4">
            <Card>
              <CardHeader title="Portal users" description="Can sign in to the merchant portal" />
              {merchant.users.length ? (
                <ul className="divide-y divide-border">
                  {merchant.users.map((u) => (
                    <li key={u.id} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                      <span><span className="font-medium">{u.name}</span><span className="block text-[12px] text-muted">{u.email}</span></span>
                      {!u.isActive && <Badge>inactive</Badge>}
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState compact title="No portal users" description="Create one from Employees with the Merchant role." />
              )}
            </Card>
            <Card>
              <CardHeader title="Fees & return policy" action={<DecisionPendingBadge question={1} />} />
              <p className="px-4 py-3 text-[12.5px] text-muted">
                Delivery fees come from the <Link href="/settings/fees" className="text-primary hover:underline">fee rules</Link>. The return/cancellation fee policy is not configured until it is confirmed by the business (open question #1).
              </p>
            </Card>
          </div>
        </div>
      )}

      {tab === "orders" && (
        <>
          <div className="mb-3 flex flex-col gap-2 sm:flex-row">
            <SearchInput placeholder="Search this merchant's orders…" />
            <FilterSelect param="status" label="Status" options={Object.entries(ORDER_STATUS).map(([v, m]) => ({ value: v, label: m.label }))} />
          </div>
          {await (async () => {
            const { rows, total: count } = await listOrders(actor, { merchantId: id, q: sp(qs, "q"), status: sp(qs, "status"), page, pageSize: 20 });
            return <OrderTable rows={rows} total={count} page={page} pageSize={20} basePath={base} searchParams={qs} columns={["tracking", "customer", "cod", "status", "custody", "created"]} empty={<EmptyState title="No orders match" />} />;
          })()}
        </>
      )}

      {tab === "finance" && fin && (
        <div className="grid gap-4 lg:grid-cols-2">
          <FinancialSummaryCard
            title="Ledger balance"
            description="Authoritative balance from the double-entry ledger. Positive = company owes the merchant."
            rows={[
              {
                label: "Balance",
                totals: fin.ledgerBalances.length ? fin.ledgerBalances.map((b) => ({ currency: b.currency, amount: b.amount })) : [],
                hint: fin.ledgerBalances.length ? undefined : "No ledger entries yet",
              },
            ]}
            footer={<span className="inline-flex items-center gap-1.5"><BookOpenCheck className="size-3.5" /> Never derived from order statuses</span>}
          />
          <FinancialSummaryCard
            title="Verified, not yet advanced"
            description="Warehouse-received orders that will enter the next advance calculation. Projection only."
            rows={
              fin.eligible.length
                ? fin.eligible.flatMap((e) => [
                    { label: `COD total · ${e.currency}`, totals: [{ currency: e.currency, amount: e.cod }], hint: `${e.count} verified orders` },
                    { label: `Delivery fees · ${e.currency}`, totals: [{ currency: e.currency, amount: `-${e.fees}` }] },
                  ])
                : [{ label: "Eligible COD", totals: [], hint: "No verified orders waiting" }]
            }
            footer={<span>Prepared into advances from Accounting → Merchant advances.</span>}
          />
          <div className="lg:col-span-2 space-y-4">
            {payable.length > 0 && (
              <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-[13px]">
                <span className="font-medium">Balance payments</span>
                {payable.map((l) => (
                  <span key={`${l.kind}-${l.cur}`} className="inline-flex items-center gap-2">
                    <span className="text-muted">{l.kind === "MERCHANT_REPAYMENT" ? "Owes us" : "Credit to pay"} <CurrencyDisplay amount={l.limit.toStorage()} currency={l.cur} className="font-medium text-fg" /></span>
                    <BalancePaymentButton kind={l.kind} partyId={id} partyName={merchant.name} currency={l.cur} limit={l.limit.toStorage()} methods={financePolicy().paymentMethods} enabled={postingEnabled()} />
                  </span>
                ))}
              </Card>
            )}
            {(fin.ledgerBalances.length ? fin.ledgerBalances.map((b) => b.currency) : [merchant.defaultCurrency]).map((cur) => (
              <MerchantStatement key={cur} actor={actor} merchantId={merchant.id} currency={cur} />
            ))}
            {advances.length > 0 && (
              <Card className="overflow-hidden">
                <CardHeader title="Advances" />
                <ul className="divide-y divide-border">
                  {advances.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
                      <Link href={`/accounting/advances/${a.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{a.code}</Link>
                      <Badge tone={ADVANCE_TONE[a.status]}>{humanize(a.status)}</Badge>
                      <span className="text-muted">{a._count.items} orders · {formatDate(a.createdAt)}</span>
                      <CurrencyDisplay amount={a.netPayable} currency={a.currency} className="ms-auto font-medium" />
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      )}
    </PageBody>
  );
}
