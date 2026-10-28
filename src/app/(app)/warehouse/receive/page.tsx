import { requirePermission } from "@/server/auth/guard";
import { incomingPickups, listBatches } from "@/server/modules/batches/queries";
import { PageBody, PageHeader } from "@/components/app/page";
import { BatchCard } from "@/components/app/batch-table";
import { StartReceipt } from "./start-receipt";

export const metadata = { title: "Warehouse receiving" };

export default async function ReceivePage() {
  await requirePermission("warehouse.scan");
  const [incoming, open] = await Promise.all([incomingPickups(), listBatches("WAREHOUSE_RECEIPT", { status: "OPEN" })]);
  return (
    <PageBody>
      <PageHeader
        title="Warehouse receiving"
        description="Independent verification of what pickup employees hand over. Only packages scanned here count as warehouse inventory and become eligible for a future merchant advance."
      />
      {open.length > 0 && (
        <section className="mb-6">
          <h2 className="mb-2 text-[14px] font-semibold">Receipts in progress</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {open.map((b) => (
              <BatchCard key={b.id} batch={b} href={`/warehouse/receive/${b.id}`} subtitle={`Receiving · ${b.assignee?.name ?? ""}`} />
            ))}
          </div>
        </section>
      )}
      <h2 className="mb-2 text-[14px] font-semibold">Incoming pickup batches</h2>
      <StartReceipt
        incoming={incoming.map((b) => ({
          id: b.id,
          code: b.code,
          merchantName: b.merchant?.name ?? "—",
          assigneeName: b.assignee?.name ?? "Unassigned",
          closedAt: b.closedAt?.toISOString() ?? null,
          inbound: b.inbound,
        }))}
      />
    </PageBody>
  );
}
