import Link from "next/link";
import { ClipboardList, PackageOpen, ScanLine, TriangleAlert, Truck } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { listBatches, pickupCandidates, pickupEmployees } from "@/server/modules/batches/queries";
import type { SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState, PageBody, PageHeader } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { BatchCard, BatchTable } from "@/components/app/batch-table";
import { NewPickupDialog } from "./new-pickup-dialog";

export const metadata = { title: "Pickup" };

export default async function PickupPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("pickup.view");
  const params = await searchParams;
  const mine = actor.role === "PICKUP" ? actor.id : undefined;
  const canCreate = hasPermission(actor.role, "pickup.scan");
  const [open, history, candidates, employees] = await Promise.all([
    listBatches("PICKUP", { status: "OPEN", assigneeId: mine, take: 60 }),
    listBatches("PICKUP", { notStatus: "OPEN", assigneeId: mine, take: 60 }),
    canCreate ? pickupCandidates() : Promise.resolve([]),
    canCreate && !mine ? pickupEmployees() : Promise.resolve([]),
  ]);
  const readyTotal = candidates.reduce((a, m) => a + (m.openBatch ? 0 : m.ready), 0);
  const inTransit = history.filter((b) => b.status === "CLOSED" && !b.receivedInId).reduce((a, b) => a + b.scanned + b.unexpected, 0);

  return (
    <PageBody>
      <PageHeader
        title="Pickup"
        description={mine ? "Your collection batches. Open a batch at the merchant, scan every package, then review and close." : "Collection batches at merchant locations. Each batch expects the registered orders of one merchant."}
        actions={
          <>
            <Button asChild variant="secondary"><Link href="/pickup/scan"><ScanLine /> Scanner</Link></Button>
            {canCreate && <NewPickupDialog merchants={candidates} employees={employees} self={mine ? { id: actor.id, name: actor.name } : undefined} />}
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard index={0} label="Open batches" value={open.length} icon={ClipboardList} tone="warning" />
        <StatCard index={1} label="Still to collect" value={open.reduce((a, b) => a + b.pending, 0)} icon={PackageOpen} tone="info" hint="In open batches" />
        <StatCard index={2} label="Ready, no batch yet" value={readyTotal} icon={ScanLine} tone="primary" hint="Registered, not in an open pickup" />
        <StatCard index={3} label="On the way to warehouse" value={inTransit} icon={Truck} tone="success" hint="Closed batches not yet received" />
      </div>

      <section className="mb-6">
        <h2 className="mb-2 text-[14px] font-semibold">Open batches</h2>
        {open.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {open.map((b) => (
              <BatchCard key={b.id} batch={b} href={`/pickup/${b.id}`} />
            ))}
          </div>
        ) : (
          <EmptyState icon={ClipboardList} title="No open pickup batches" description={canCreate ? "Open a batch when you arrive at a merchant." : undefined} />
        )}
      </section>

      <section>
        <h2 className="mb-2 flex items-center gap-2 text-[14px] font-semibold">
          History {history.some((b) => b.missing) && <TriangleAlert className="size-4 text-warning" aria-label="Some batches closed with packages not collected" />}
        </h2>
        <BatchTable rows={history} hrefBase="/pickup" searchParams={params} />
      </section>
    </PageBody>
  );
}
