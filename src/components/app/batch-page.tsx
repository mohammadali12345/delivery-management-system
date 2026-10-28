// Server wrapper shared by /pickup/[id] and /warehouse/receive/[id]: an open batch
// the viewer may scan into shows the live workspace; otherwise the read-only detail.
import Link from "next/link";
import { hasPermission } from "@/domain/permissions";
import { SCAN_RESULT_META } from "@/domain/scan-results";
import type { Actor } from "@/server/auth/guard";
import { batchProgress, type BatchFull } from "@/server/modules/batches/queries";
import { scanPermission } from "@/server/modules/scanning/engine";
import { formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/primitives";
import { PageBody, PageHeader } from "./page";
import { BatchDetail } from "./batch-detail";
import { BatchWorkspace, CloseBatchButton, RefreshExpectedButton, type WorkspaceItem } from "./batch-workspace";

export function canScanBatch(actor: Actor, batch: Pick<BatchFull, "type" | "assigneeId">) {
  const perm = scanPermission(batch.type);
  if (!perm || !hasPermission(actor.role, perm)) return false;
  return actor.role !== "PICKUP" || batch.assigneeId === actor.id;
}

export async function BatchPage({ actor, batch }: { actor: Actor; batch: BatchFull }) {
  const kind = batch.type as "PICKUP" | "WAREHOUSE_RECEIPT";
  const live = batch.status === "OPEN" && canScanBatch(actor, batch);
  const progress = await batchProgress(batch.id);

  const description =
    kind === "PICKUP" ? (
      <>Pickup from <span className="font-medium text-fg">{batch.merchant?.name}</span> · assigned to {batch.assignee?.name ?? "—"} · opened {formatDateTime(batch.openedAt)}</>
    ) : batch.sources.length ? (
      <>
        Receiving {batch.sources.length} pickup batch{batch.sources.length > 1 ? "es" : ""}:{" "}
        {batch.sources.map((s, i) => (
          <span key={s.id}>
            {i > 0 && ", "}
            <Link href={`/pickup/${s.id}`} className="font-mono text-fg hover:text-primary">{s.code}</Link>
          </span>
        ))}
      </>
    ) : (
      <>Exceptions receipt — every package scanned here is outside a pickup batch (found or stray packages)</>
    );

  const items: WorkspaceItem[] = batch.items.map((i) => ({
    orderId: i.order.id,
    trackingCode: i.order.trackingCode,
    barcode: i.order.barcode,
    customerName: i.order.customerName,
    zoneName: i.order.zone.name,
    merchantName: i.order.merchant.name,
    expected: i.expected,
    result: i.result,
    scannedAt: i.scannedAt?.toISOString() ?? null,
  }));

  return (
    <PageBody className={live ? "max-w-[1400px]" : undefined}>
      <PageHeader
        title={<span className="font-mono">{batch.code}</span>}
        meta={<Badge tone={batch.status === "OPEN" ? "warning" : batch.status === "CLOSED" ? "success" : "neutral"}>{batch.status.toLowerCase()}</Badge>}
        description={description}
        actions={
          live && (
            <>
              {kind === "PICKUP" && <RefreshExpectedButton batchId={batch.id} />}
              <CloseBatchButton
                batch={{ id: batch.id, code: batch.code, type: kind }}
                progress={progress}
                remaining={batch.items.filter((i) => i.result === "PENDING").map((i) => ({ trackingCode: i.order.trackingCode, customerName: i.order.customerName }))}
              />
            </>
          )
        }
      />
      {live ? (
        <BatchWorkspace
          key={batch.items.length}
          batch={{ id: batch.id, code: batch.code, type: kind }}
          initialItems={items}
          initialProgress={progress}
          initialRecent={batch.scanEvents.map((s) => ({
            id: s.id,
            code: s.rawCode,
            status: SCAN_RESULT_META[s.result].tone,
            title: s.order ? `${SCAN_RESULT_META[s.result].label} · ${s.order.trackingCode} · ${s.order.customerName}` : SCAN_RESULT_META[s.result].label,
            detail: `${s.message ?? ""}${s.message ? " · " : ""}${s.user.name}`,
            href: s.order ? `/orders/${s.order.id}` : undefined,
            at: s.createdAt,
          }))}
        />
      ) : (
        <BatchDetail batch={batch} />
      )}
    </PageBody>
  );
}
