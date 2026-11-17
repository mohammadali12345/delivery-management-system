import Link from "next/link";
import { ArrowRight, CircleCheck, Clock, Package, Truck, Undo2, Warehouse } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { orderScope } from "@/server/modules/orders/scope";
import { formatRelative } from "@/lib/utils";
import { Card, CardHeader } from "@/components/ui/primitives";
import { PageHeader } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { CurrencyDisplay, FinancialSummaryCard } from "@/components/app/currency";
import { OrderStatusBadge } from "@/components/app/status";

export const metadata = { title: "Overview" };

export default async function PortalHome() {
  const actor = await requirePermission("portal.access");
  const scope = orderScope(actor);
  const [byStatus, cod, recent] = await Promise.all([
    db.order.groupBy({ by: ["status"], where: scope, _count: true }),
    db.order.groupBy({ by: ["currency"], where: { AND: [scope, { status: { notIn: ["CANCELLED", "VOIDED", "REJECTED", "LOST"] } }] }, _sum: { codAmount: true } }),
    db.order.findMany({ where: scope, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, trackingCode: true, customerName: true, status: true, codAmount: true, currency: true, createdAt: true, zone: { select: { name: true } } } }),
  ]);
  const c = (s: string[]) => byStatus.filter((r) => s.includes(r.status)).reduce((a, r) => a + r._count, 0);
  return (
    <>
      <PageHeader title={`Welcome, ${actor.name.split(" ")[0]}`} description="Track your packages from pickup to delivery." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard index={0} label="All orders" value={byStatus.reduce((a, r) => a + r._count, 0)} icon={Package} tone="primary" href="/portal/orders" />
        <StatCard index={1} label="Pending pickup" value={c(["PENDING_VALIDATION", "REGISTERED"])} icon={Clock} tone="warning" />
        <StatCard index={2} label="In warehouse" value={c(["PICKED_UP", "IN_WAREHOUSE"])} icon={Warehouse} tone="info" />
        <StatCard index={3} label="Out for delivery" value={c(["OUT_FOR_DELIVERY", "ATTEMPTED", "POSTPONED"])} icon={Truck} tone="primary" />
        <StatCard index={4} label="Delivered" value={c(["DELIVERED"])} icon={CircleCheck} tone="success" />
        <StatCard index={5} label="Cancelled" value={c(["CANCELLED"])} icon={Undo2} tone="danger" href="/portal/returns" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Latest orders" action={<Link href="/portal/orders" className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-fg">All orders <ArrowRight className="size-3.5 rtl-flip" /></Link>} />
          <ul className="divide-y divide-border">
            {recent.map((o) => (
              <li key={o.id}>
                <Link href={`/portal/orders/${o.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium">{o.customerName} <span className="font-mono text-[11.5px] font-normal text-subtle">{o.trackingCode}</span></span>
                    <span className="block text-[12px] text-muted">{o.zone.name} · {formatRelative(o.createdAt)}</span>
                  </span>
                  <CurrencyDisplay amount={o.codAmount} currency={o.currency} className="hidden text-[13px] sm:inline" />
                  <OrderStatusBadge status={o.status} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <FinancialSummaryCard
          title="Your money"
          description="COD value of active and delivered orders"
          rows={[{ label: "Total COD", totals: cod.map((x) => ({ currency: x.currency, amount: x._sum.codAmount?.toFixed(2) ?? "0" })) }]}
          footer={<Link href="/portal/statements" className="hover:text-fg">Advances, payments and your balance → Statements</Link>}
        />
      </div>
    </>
  );
}
