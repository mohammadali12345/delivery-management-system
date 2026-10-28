// Physical custody of one order: where it is, who had it before, the last scan,
// and the full custody and scan history (from append-only custody/scan records).
import Link from "next/link";
import { ArrowRight, ScanLine, TriangleAlert } from "lucide-react";
import type { getOrder } from "@/server/modules/orders/queries";
import { SCAN_RESULT_META } from "@/domain/scan-results";
import { BATCH_TYPE_LABEL, batchHref, ORDER_STATUS_LABEL } from "@/lib/labels";
import { formatDateTime, formatRelative } from "@/lib/utils";
import { Badge, Card, CardHeader } from "@/components/ui/primitives";
import { CUSTODY, CustodyBadge } from "./status";

type Order = NonNullable<Awaited<ReturnType<typeof getOrder>>>;
const TONE = { ok: "success", warn: "warning", error: "danger" } as const;

function BatchLink({ batch }: { batch: { id: string; code: string; type: keyof typeof BATCH_TYPE_LABEL } | null }) {
  if (!batch) return null;
  const href = batchHref(batch);
  return href ? (
    <Link href={href} className="font-mono text-[12px] hover:text-primary">{batch.code}</Link>
  ) : (
    <span className="font-mono text-[12px]">{batch.code}</span>
  );
}

export function CustodyPanel({ order }: { order: Order }) {
  const latest = order.custodyEvents[0];
  const lastScan = order.scanEvents[0];
  return (
    <>
      <Card>
        <CardHeader title="Custody" description="Where the package physically is. Changed only by recorded scans." />
        {order.custody === "MISSING" && (
          <div className="flex items-start gap-2 border-b border-border bg-danger-soft/60 px-4 py-2.5 text-[12.5px] text-danger-fg">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              Missing since {latest ? formatDateTime(latest.createdAt) : "—"}. Last responsible: <span className="font-medium">{order.custodyHolder?.name ?? "unknown"}</span>. Scanning it in any warehouse receipt records it as found.
            </span>
          </div>
        )}
        <dl className="grid gap-px bg-border sm:grid-cols-2 xl:grid-cols-4">
          {[
            { k: "Current location", v: <CustodyBadge custody={order.custody} /> },
            { k: "Current custodian", v: order.custodyHolder?.name ?? (order.custody === "AT_WAREHOUSE" ? "Warehouse" : order.custody === "AT_MERCHANT" ? "Merchant" : "—") },
            { k: "Previous custodian", v: latest?.fromCustody ? `${latest.fromHolder?.name ?? CUSTODY[latest.fromCustody].label}` : "—" },
            {
              k: "Last scan",
              v: lastScan ? (
                <span className="flex flex-col">
                  <span>{formatRelative(lastScan.createdAt)} · {lastScan.user.name}</span>
                  <span className="text-[12px] text-muted">{SCAN_RESULT_META[lastScan.result].label}{lastScan.batch ? <> · <BatchLink batch={lastScan.batch} /></> : null}</span>
                </span>
              ) : (
                "Never scanned"
              ),
            },
          ].map((x) => (
            <div key={x.k} className="bg-surface px-4 py-3">
              <dt className="text-[11.5px] font-medium uppercase tracking-[0.05em] text-subtle">{x.k}</dt>
              <dd className="mt-1.5 text-[13px]">{x.v}</dd>
            </div>
          ))}
        </dl>
        <div className="border-t border-border px-4 py-2.5 text-[12.5px] text-muted">
          Operational status: <span className="font-medium text-fg">{ORDER_STATUS_LABEL[order.status]}</span>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title="Custody history" description="Every movement, newest first" />
        <ol className="divide-y divide-border">
          {order.custodyEvents.map((e) => (
            <li key={e.id} className="px-4 py-2.5 text-[13px]">
              <div className="flex flex-wrap items-center gap-2">
                {e.fromCustody ? <CustodyBadge custody={e.fromCustody} /> : <span className="text-[12px] text-subtle">Registered</span>}
                <ArrowRight className="size-3.5 text-subtle rtl-flip" aria-hidden />
                <CustodyBadge custody={e.toCustody} />
                {e.toHolder && <span className="text-[12.5px] text-muted">→ {e.toHolder.name}</span>}
                <span className="ms-auto tabular text-[12px] text-subtle">{formatDateTime(e.createdAt)}</span>
              </div>
              <div className="mt-1 text-[12.5px] text-muted">
                {e.batch && e.reason.includes(e.batch.code) ? (
                  <>
                    {e.reason.replace(` · ${e.batch.code}`, "")} · <BatchLink batch={e.batch} />
                  </>
                ) : (
                  <>
                    {e.reason}
                    {e.batch && <> · <BatchLink batch={e.batch} /></>}
                  </>
                )}{" "}
                · by {e.actor.name}
              </div>
            </li>
          ))}
          {order.custodyEvents.length === 0 && <li className="px-4 py-6 text-center text-[12.5px] text-subtle">No custody records.</li>}
        </ol>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title="Scan history" description="All scans of this package, including duplicates and rejected scans" />
        {order.scanEvents.length ? (
          <ul className="divide-y divide-border">
            {order.scanEvents.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-[12.5px]">
                <ScanLine className="size-3.5 text-subtle" aria-hidden />
                <Badge tone={TONE[SCAN_RESULT_META[s.result].tone]}>{SCAN_RESULT_META[s.result].label}</Badge>
                <span className="min-w-0 flex-1 truncate text-muted">
                  {s.batch ? <>{BATCH_TYPE_LABEL[s.batch.type]} <BatchLink batch={s.batch} /></> : "Lookup"} · {s.user.name}
                  {s.message ? ` · ${s.message}` : ""}
                </span>
                <span className="tabular text-subtle">{formatDateTime(s.createdAt)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-6 text-center text-[12.5px] text-subtle">Not scanned yet.</p>
        )}
      </Card>
    </>
  );
}
