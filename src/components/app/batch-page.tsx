// Server wrapper shared by every batch page (pickup, warehouse receipt, dispatch
// run, return check-in, merchant handover): an open batch the viewer may scan
// into shows the live workspace; otherwise the read-only detail.
import Link from "next/link";
import { Printer } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { SCAN_RESULT_META } from "@/domain/scan-results";
import { SIMULATED_SCAN_DEVICE } from "@/domain/scan-simulation";
import { scanSimulationEnabled } from "@/server/scan-simulation";
import type { Actor } from "@/server/auth/guard";
import { batchProgress, type BatchFull } from "@/server/modules/batches/queries";
import { scanPermission } from "@/server/modules/scanning/engine";
import { formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { PageBody, PageHeader } from "./page";
import { BatchDetail } from "./batch-detail";
import { BatchLiveProvider, BatchWorkspace, CloseBatchButton, RefreshExpectedButton, type Kind, type WorkspaceItem } from "./batch-workspace";

export function canScanBatch(actor: Actor, batch: Pick<BatchFull, "type" | "assigneeId">) {
  const perm = scanPermission(batch.type);
  if (!perm || !hasPermission(actor.role, perm)) return false;
  return actor.role !== "PICKUP" || batch.assigneeId === actor.id;
}

export async function BatchPage({ actor, batch }: { actor: Actor; batch: BatchFull }) {
  const kind: Kind = batch.type;
  const live = batch.status === "OPEN" && canScanBatch(actor, batch);
  const progress = await batchProgress(batch.id);

  const description =
    kind === "PICKUP" ? (
      <>Pickup from <span className="font-medium text-fg">{batch.merchant?.name}</span> · assigned to {batch.assignee?.name ?? "—"} · opened {formatDateTime(batch.openedAt)}</>
    ) : kind === "DISPATCH" ? (
      <>Delivery run for <span className="font-medium text-fg">{batch.assignee?.name}</span> · opened {formatDateTime(batch.openedAt)} by {batch.openedBy.name}. A package is handed to the driver only by its loading scan.</>
    ) : kind === "RETURN_RECEIPT" ? (
      <>Check-in of everything <span className="font-medium text-fg">{batch.assignee?.name}</span> brings back: returns, failed and postponed deliveries · opened {formatDateTime(batch.openedAt)}</>
    ) : kind === "MERCHANT_RETURN" ? (
      <>Returned packages handed back to <span className="font-medium text-fg">{batch.merchant?.name}</span> by {batch.assignee?.name ?? "—"} · opened {formatDateTime(batch.openedAt)}</>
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

  const page = (
    <PageBody className={live ? "max-w-[1400px]" : undefined}>
      <PageHeader
        title={<span className="font-mono">{batch.code}</span>}
        meta={<Badge tone={batch.status === "OPEN" ? "warning" : batch.status === "CLOSED" ? "success" : "neutral"}>{batch.status.toLowerCase()}</Badge>}
        description={description}
        actions={
          <>
            {kind === "DISPATCH" && (
              <Button variant="secondary" asChild>
                <Link href={`/dispatch/${batch.id}/manifest`}><Printer /> Manifest</Link>
              </Button>
            )}
            {live && kind === "PICKUP" && <RefreshExpectedButton batchId={batch.id} />}
            {live && <CloseBatchButton batch={{ id: batch.id, code: batch.code, type: kind }} canKeepWithDriver={hasPermission(actor.role, "dispatch.manage")} />}
          </>
        }
      />
      {live ? (
        <BatchWorkspace
          batch={{ id: batch.id, code: batch.code, type: kind }}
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
      ) : (
        <BatchDetail batch={batch} />
      )}
    </PageBody>
  );
  // Remount (fresh live state) when the server-side item list changes, e.g. after "Refresh expected".
  return live ? (
    <BatchLiveProvider key={batch.items.length} initialItems={items} initialProgress={progress} simulation={scanSimulationEnabled()}>
      {page}
    </BatchLiveProvider>
  ) : (
    page
  );
}
