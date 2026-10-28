import { notFound } from "next/navigation";
import { CheckCheck } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { getBatch } from "@/server/modules/batches/queries";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/overlays";
import { PageBody, PageHeader } from "@/components/app/page";
import { BatchDetail } from "@/components/app/batch-detail";

export const metadata = { title: "Pickup batch" };

export default async function PickupBatchPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("pickup.view");
  const { id } = await params;
  const batch = await getBatch(id);
  if (!batch || batch.type !== "PICKUP" || (actor.role === "PICKUP" && batch.assigneeId !== actor.id)) notFound();
  return (
    <PageBody>
      <PageHeader
        title={<span className="font-mono">{batch.code}</span>}
        description={`Pickup from ${batch.merchant?.name ?? "merchant"}`}
        actions={
          batch.status === "OPEN" && (
            <Tip content="Closing a batch with missing-item review arrives in Phase 3">
              <span><Button disabled><CheckCheck /> Review & close</Button></span>
            </Tip>
          )
        }
      />
      <BatchDetail batch={batch} />
    </PageBody>
  );
}
