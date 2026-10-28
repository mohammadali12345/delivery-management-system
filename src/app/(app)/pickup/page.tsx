import Link from "next/link";
import { ClipboardList, PackageOpen, Plus, ScanLine, TriangleAlert } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { listBatches } from "@/server/modules/batches/queries";
import type { SearchParams } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/overlays";
import { PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { StatCard } from "@/components/app/stat-card";
import { BatchTable } from "@/components/app/batch-table";

export const metadata = { title: "Pickup" };

export default async function PickupPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requirePermission("pickup.view");
  const params = await searchParams;
  const batches = await listBatches("PICKUP", { take: 60, assigneeId: actor.role === "PICKUP" ? actor.id : undefined });
  const open = batches.filter((b) => b.status === "OPEN");

  return (
    <PageBody>
      <PageHeader
        title="Pickup"
        description="Collection batches at merchant locations. Each batch lists the orders expected from one merchant."
        actions={
          <>
            <Button asChild variant="secondary"><Link href="/pickup/scan"><ScanLine /> Scanner</Link></Button>
            <Tip content="Creating pickup batches arrives in Phase 3">
              <span><Button disabled><Plus /> New batch</Button></span>
            </Tip>
          </>
        }
      />
      <PreviewBanner phase={3}>Batches and scans shown here are real records. Creating batches, recording pickup scans and closing a batch with missing-item review are built in Phase 3.</PreviewBanner>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard index={0} label="Open batches" value={open.length} icon={ClipboardList} tone="warning" />
        <StatCard index={1} label="Awaiting pickup" value={open.reduce((a, b) => a + b.pending, 0)} icon={PackageOpen} tone="info" hint="Orders in open batches" />
        <StatCard index={2} label="Collected (shown batches)" value={batches.reduce((a, b) => a + b.scanned, 0)} icon={ScanLine} tone="success" />
        <StatCard index={3} label="Missing at handover" value={batches.reduce((a, b) => a + b.missing, 0)} icon={TriangleAlert} tone="danger" />
      </div>
      <BatchTable rows={batches} hrefBase="/pickup" searchParams={params} />
    </PageBody>
  );
}
