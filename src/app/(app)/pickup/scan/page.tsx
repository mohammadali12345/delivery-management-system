import { redirect } from "next/navigation";
import { requirePermission } from "@/server/auth/guard";
import { listBatches } from "@/server/modules/batches/queries";
import { Card } from "@/components/ui/primitives";
import { PageBody, PageHeader } from "@/components/app/page";
import { BatchCard } from "@/components/app/batch-table";
import { ScanStation } from "@/components/app/scan-station";

export const metadata = { title: "Pickup scanner" };

/** Entry point for the scanner: jumps straight into your only open batch, otherwise lets you choose. */
export default async function PickupScanPage() {
  const actor = await requirePermission("pickup.scan");
  const open = await listBatches("PICKUP", { status: "OPEN", assigneeId: actor.role === "PICKUP" ? actor.id : undefined });
  if (actor.role === "PICKUP" && open.length === 1) redirect(`/pickup/${open[0]!.id}`);
  return (
    <PageBody className="max-w-[1200px]">
      <PageHeader title="Pickup scanner" description="Scans are recorded inside a pickup batch. Choose the batch for the merchant you are at." />
      {open.length > 0 ? (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {open.map((b) => (
            <BatchCard key={b.id} batch={b} href={`/pickup/${b.id}`} />
          ))}
        </div>
      ) : (
        <Card className="mb-6 px-5 py-6 text-[13px] text-muted">No open pickup batches. Open one from the Pickup page when you arrive at a merchant.</Card>
      )}
      <h2 className="mb-2 text-[14px] font-semibold">Check a barcode</h2>
      <p className="mb-3 text-[12.5px] text-muted">Look up any code to test your scanner. Nothing is recorded here and custody does not change.</p>
      <ScanStation title="Barcode lookup" />
    </PageBody>
  );
}
