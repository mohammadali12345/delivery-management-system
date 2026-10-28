// Batch detail view shared by pickup, warehouse receipt and dispatch batches.
import Link from "next/link";
import { CircleCheck, CircleHelp, Clock, TriangleAlert } from "lucide-react";
import type { getBatch } from "@/server/modules/batches/queries";
import { formatDateTime, formatTime } from "@/lib/utils";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { CurrencyDisplay } from "./currency";
import { CustodyBadge } from "./status";

type Batch = NonNullable<Awaited<ReturnType<typeof getBatch>>>;

const RESULT = {
  SCANNED: { label: "Scanned", tone: "success", Icon: CircleCheck },
  PENDING: { label: "Expected", tone: "neutral", Icon: Clock },
  MISSING: { label: "Missing", tone: "danger", Icon: TriangleAlert },
  UNEXPECTED: { label: "Unexpected", tone: "warning", Icon: CircleHelp },
} as const;

export function BatchDetail({ batch }: { batch: Batch }) {
  const n = (r: keyof typeof RESULT) => batch.items.filter((i) => i.result === r).length;
  const expected = batch.items.filter((i) => i.expected).length;
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { l: "Expected", v: expected, c: "" },
            { l: "Scanned", v: n("SCANNED"), c: "text-success-fg" },
            { l: batch.status === "OPEN" ? "Still expected" : "Missing", v: batch.status === "OPEN" ? n("PENDING") : n("MISSING"), c: n("MISSING") ? "text-danger-fg" : "" },
            { l: "Unexpected", v: n("UNEXPECTED"), c: n("UNEXPECTED") ? "text-warning-fg" : "" },
          ].map((s) => (
            <Card key={s.l} className="px-4 py-3">
              <div className="text-[12px] text-muted">{s.l}</div>
              <div className={`tabular mt-1 text-[22px] font-semibold ${s.c}`}>{s.v}</div>
            </Card>
          ))}
        </div>
        <Card className="overflow-hidden">
          <CardHeader title="Items" description={batch.status === "OPEN" ? "Waiting to be scanned" : "Final result of this batch"} />
          <ul className="divide-y divide-border">
            {batch.items.map((i) => {
              const r = RESULT[i.result];
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13px]">
                  <Badge tone={r.tone}><r.Icon />{r.label}</Badge>
                  <Link href={`/orders/${i.order.id}`} className="font-mono text-[12.5px] font-medium hover:text-primary">{i.order.trackingCode}</Link>
                  <span className="font-mono text-[12px] text-subtle">{i.order.barcode}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{i.order.customerName} · {i.order.zone.name}</span>
                  <CurrencyDisplay amount={i.order.codAmount} currency={i.order.currency} className="text-[12.5px]" />
                  <CustodyBadge custody={i.order.custody} />
                  <span className="tabular w-12 text-end text-[12px] text-subtle">{i.scannedAt ? formatTime(i.scannedAt) : "—"}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
      <div className="space-y-4">
        <Card>
          <CardHeader title="Batch" />
          <dl className="space-y-2 px-4 py-3 text-[13px]">
            {[
              ["Status", <Badge key="s" tone={batch.status === "OPEN" ? "warning" : "success"}>{batch.status.toLowerCase()}</Badge>],
              ["Merchant", batch.merchant?.name ?? "Multiple"],
              ["Assigned to", batch.assignee?.name ?? "—"],
              ["Opened by", batch.openedBy.name],
              ["Opened", formatDateTime(batch.openedAt)],
              ["Closed", batch.closedAt ? formatDateTime(batch.closedAt) : "—"],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex justify-between gap-3">
                <dt className="text-muted">{k}</dt>
                <dd className="text-end">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <Card className="overflow-hidden">
          <CardHeader title="Scan log" description="Every scan is kept, including duplicates and unknown codes" />
          {batch.scanEvents.length ? (
            <ul className="max-h-96 divide-y divide-border overflow-auto">
              {batch.scanEvents.map((s) => (
                <li key={s.id} className="flex items-center gap-2.5 px-4 py-2 text-[12.5px]">
                  <Badge tone={s.result === "OK" ? "success" : s.result === "DUPLICATE" ? "warning" : "danger"}>{s.result.toLowerCase().replace("_", " ")}</Badge>
                  <span className="min-w-0 flex-1 truncate font-mono">{s.rawCode}</span>
                  <span className="tabular text-subtle">{formatTime(s.createdAt)}</span>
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
