import Link from "next/link";
import { Wallet } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { listDrivers, type DriverRow } from "@/server/modules/drivers/queries";
import type { SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/overlays";
import { EmptyState, PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { DataTable, type Column } from "@/components/app/data-table";
import { MoneyStack } from "@/components/app/currency";

export const metadata = { title: "Driver settlements" };

const columns: Column<DriverRow>[] = [
  { key: "driver", header: "Driver", mobile: "title", cell: (d) => <Link href={`/drivers/${d.id}`} className="font-medium hover:text-primary">{d.name}</Link> },
  { key: "load", header: "Carrying now", align: "end", mobile: "meta", cell: (d) => <span className="tabular">{d.activeLoad}</span> },
  { key: "cod", header: "Expected cash (unreconciled)", align: "end", mobile: "meta", cell: (d) => <MoneyStack totals={d.codHeld} className="items-end font-medium" /> },
  {
    key: "action",
    header: "",
    align: "end",
    cell: () => (
      <Tip content="Settlement sessions arrive in Phase 5">
        <span><Button size="sm" variant="secondary" disabled><Wallet /> Open settlement</Button></span>
      </Tip>
    ),
  },
];

export default async function SettlementsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requirePermission("accounting.view");
  const params = await searchParams;
  const drivers = (await listDrivers()).filter((d) => d.codHeld.length > 0 || d.activeLoad > 0);
  return (
    <PageBody>
      <PageHeader title="Driver settlements" description="End-of-shift cash reconciliation: expected COD versus cash handed over, with shortages and overages recorded." />
      <PreviewBanner phase={5}>
        Expected cash is computed from delivered orders. Because no settlement has ever been recorded in this development dataset, it covers the whole demo history. Shortage handling waits for open question #7.
      </PreviewBanner>
      <DataTable rows={drivers} columns={columns} rowKey={(d) => d.id} basePath="/accounting/settlements" searchParams={params} empty={<EmptyState icon={Wallet} title="No cash waiting to be reconciled" />} />
    </PageBody>
  );
}
