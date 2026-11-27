import Link from "next/link";
import { notFound } from "next/navigation";
import CurrentReceipt from "@/app/(app)/warehouse/receive/[id]/page";
import { SCAN_RESULT_META } from "@/domain/scan-results";
import { SIMULATED_SCAN_DEVICE } from "@/domain/scan-simulation";
import { scanSimulationEnabled } from "@/server/scan-simulation";
import { requirePermission } from "@/server/auth/guard";
import { batchProgress, getBatch } from "@/server/modules/batches/queries";
import { formatDateTime } from "@/lib/utils";
import { canScanBatch } from "@/components/app/batch-page";
import { BatchLiveProvider, CloseBatchButton, type WorkspaceItem } from "@/components/app/batch-workspace";
import { ScanConsole } from "@/components/v2/scan-console";
import { PageTitle } from "@/components/v2/ui";

export const metadata = { title: "Receiving (preview)" };

/** v2 receiving console. Closed receipts (or viewers who cannot scan) show the receipt detail screen, inside the preview. */
export default async function PreviewReceipt({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("warehouse.view");
  const { id } = await params;
  const batch = await getBatch(id);
  if (!batch || batch.type !== "WAREHOUSE_RECEIPT") notFound();
  if (batch.status !== "OPEN" || !canScanBatch(actor, batch)) return <CurrentReceipt params={params} />;
  const progress = await batchProgress(batch.id);

  const items: WorkspaceItem[] = batch.items.map((i) => ({
    orderId: i.order.id, trackingCode: i.order.trackingCode, barcode: i.order.barcode, customerName: i.order.customerName,
    zoneName: i.order.zone.name, merchantName: i.order.merchant.name, expected: i.expected, result: i.result, scannedAt: i.scannedAt?.toISOString() ?? null,
  }));

  return (
    <BatchLiveProvider key={batch.items.length} initialItems={items} initialProgress={progress} simulation={scanSimulationEnabled()}>
      <div className="mx-auto w-full max-w-[1480px] px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
        <PageTitle
          title={<span className="font-mono">{batch.code}</span>}
          subtitle={
            batch.sources.length ? (
              <>Receiving {batch.sources.map((s, i) => <span key={s.id}>{i > 0 && ", "}<Link href={`/pickup/${s.id}`} className="font-mono text-fg hover:text-primary">{s.code}</Link></span>)} · opened {formatDateTime(batch.openedAt)}</>
            ) : (
              <>Exceptions receipt — found or stray packages · opened {formatDateTime(batch.openedAt)}</>
            )
          }
          actions={<CloseBatchButton batch={{ id: batch.id, code: batch.code, type: "WAREHOUSE_RECEIPT" }} />}
        />
        <ScanConsole
          batch={{ id: batch.id, code: batch.code, type: "WAREHOUSE_RECEIPT" }}
          initialRecent={batch.scanEvents.map((s) => ({
            id: s.id,
            code: s.rawCode,
            status: SCAN_RESULT_META[s.result].tone,
            title: (s.device === SIMULATED_SCAN_DEVICE ? "Simulated scan · " : "") + (s.order ? `${SCAN_RESULT_META[s.result].label} · ${s.order.trackingCode} · ${s.order.customerName}` : SCAN_RESULT_META[s.result].label),
            detail: `${s.message ?? ""}${s.message ? " · " : ""}${s.user.name}`,
            href: s.order ? `/orders/${s.order.id}` : undefined,
            at: s.createdAt,
          }))}
        />
      </div>
    </BatchLiveProvider>
  );
}
