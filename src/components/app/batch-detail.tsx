// Read-only batch view shared by every batch type.
import Link from "next/link";
import { CircleCheck, CircleHelp, Clock, TriangleAlert } from "lucide-react";
import type { BatchFull } from "@/server/modules/batches/queries";
import { SCAN_RESULT_META } from "@/domain/scan-results";
import { formatDateTime, formatTime } from "@/lib/utils";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { CurrencyDisplay } from "./currency";
import { CustodyBadge } from "./status";

const RESULT = {
  SCANNED: { label: "Scanned", tone: "success", Icon: CircleCheck },
  PENDING: { label: "Expected", tone: "neutral", Icon: Clock },
  MISSING: { label: "Not scanned", tone: "danger", Icon: TriangleAlert },
  UNEXPECTED: { label: "Not on list", tone: "warning", Icon: CircleHelp },
} as const;

const TONE = { ok: "success", warn: "warning", error: "danger" } as const;

export function BatchDetail({ batch }: { batch: BatchFull }) {
  const n = (r: keyof typeof RESULT) => batch.items.filter((i) => i.result === r).length;
  const expected = batch.items.filter((i) => i.expected).length;
  const open = batch.status === "OPEN";
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3 [&>*]:min-w-0">
      <div className="space-y-4 xl:col-span-2">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { l: "Expected", v: expected, c: "" },
            { l: "Scanned", v: n("SCANNED"), c: "text-success-fg" },
            { l: open ? "Still expected" : "Not scanned", v: open ? n("PENDING") : n("MISSING"), c: n("MISSING") ? "text-danger-fg" : "" },
            { l: "Not on list", v: n("UNEXPECTED"), c: n("UNEXPECTED") ? "text-warning-fg" : "" },
          ].map((s) => (
            <Card key={s.l} className="px-4 py-3">
              <div className="text-[12px] text-muted">{s.l}</div>
              <div className={`tabular mt-1 text-[22px] font-semibold ${s.c}`}>{s.v}</div>
            </Card>
          ))}
        </div>
        <Card className="overflow-hidden">
          <CardHeader title="Items" description={open ? "Waiting to be scanned" : "Final result of this batch"} />
          {batch.items.length ? (
            <ul className="divide-y divide-border">
              {batch.items.map((i) => {
                const r = RESULT[i.result];
                return (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
                    <Badge tone={r.tone}><r.Icon />{r.label}</Badge>
                    <Link href={`/orders/${i.order.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{i.order.trackingCode}</Link>
                    <span className="font-mono text-[12px] text-subtle">{i.order.barcode}</span>
                    <span className="min-w-0 flex-1 truncate text-muted">
                      {i.order.customerName} · {i.order.zone.name}
                      {batch.type !== "PICKUP" && batch.type !== "MERCHANT_RETURN" && <> · {i.order.merchant.name}</>}
                    </span>
                    <CurrencyDisplay amount={i.order.codAmount} currency={i.order.currency} className="text-[12.5px]" />
                    <CustodyBadge custody={i.order.custody} />
                    <span className="tabular w-12 text-end text-[12px] text-subtle">{i.scannedAt ? formatTime(i.scannedAt) : "—"}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-4 py-8 text-center text-[12.5px] text-subtle">No items in this batch.</p>
          )}
        </Card>
      </div>
      <div className="space-y-4">
        <Card>
          <CardHeader title="Batch" />
          <dl className="space-y-2 px-4 py-3 text-[13px]">
            {[
              ["Status", <Badge key="s" tone={open ? "warning" : batch.status === "CLOSED" ? "success" : "neutral"}>{batch.status.toLowerCase()}</Badge>],
              ["Merchant", batch.merchant?.name ?? "Multiple"],
              [batch.type === "DISPATCH" || batch.type === "RETURN_RECEIPT" ? "Driver" : "Assigned to", batch.assignee?.name ?? "—"],
              ["Opened by", batch.openedBy.name],
              ["Opened", formatDateTime(batch.openedAt)],
              ["Closed", batch.closedAt ? `${formatDateTime(batch.closedAt)}${batch.closedBy ? ` · ${batch.closedBy.name}` : ""}` : "—"],
              ...(batch.type === "PICKUP"
                ? [["Warehouse receipt", batch.receivedIn ? <Link key="r" href={`/warehouse/receive/${batch.receivedIn.id}`} className="font-mono hover:text-primary">{batch.receivedIn.code}</Link> : open ? "—" : "Not received yet"]]
                : []),
            ].map(([k, v]) => (
              <div key={String(k)} className="flex justify-between gap-3">
                <dt className="text-muted">{k}</dt>
                <dd className="text-end">{v}</dd>
              </div>
            ))}
          </dl>
          {batch.closeNote && (
            <div className="border-t border-border px-4 py-3 text-[12.5px]">
              <div className="text-muted">Closing note</div>
              <p className="mt-0.5">{batch.closeNote}</p>
            </div>
          )}
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Scan log" description="Every scan is kept, including duplicates and unknown codes" />
          {batch.scanEvents.length ? (
            <ul className="max-h-96 divide-y divide-border overflow-auto">
              {batch.scanEvents.map((s) => (
                <li key={s.id} className="px-4 py-2 text-[12.5px]">
                  <div className="flex items-center gap-2.5">
                    <Badge tone={TONE[SCAN_RESULT_META[s.result].tone]}>{SCAN_RESULT_META[s.result].label}</Badge>
                    <span className="min-w-0 flex-1 truncate font-mono">{s.rawCode}</span>
                    <span className="tabular text-subtle">{formatTime(s.createdAt)}</span>
                  </div>
                  {s.message && <div className="mt-0.5 truncate text-[12px] text-muted">{s.message} · {s.user.name}</div>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-6 text-center text-[12.5px] text-subtle">No scans recorded yet.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
