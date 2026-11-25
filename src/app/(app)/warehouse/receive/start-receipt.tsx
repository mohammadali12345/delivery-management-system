"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { Inbox, PackageCheck, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { cn, formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { EmptyState } from "@/components/app/page";
import { createReceiptAction } from "../../batches/actions";

type Incoming = { id: string; code: string; merchantName: string; assigneeName: string; closedAt: string | null; inbound: number };

/** Pick the pickup batches being handed over, then open one receipt for all of them. */
export function StartReceipt({ incoming, basePath = "/warehouse/receive" }: { incoming: Incoming[]; basePath?: string }) {
  const router = useAppRouter();
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<"batches" | "exceptions" | null>(null);
  const total = incoming.filter((b) => selected.has(b.id)).reduce((a, b) => a + b.inbound, 0);
  const byAgent = Object.entries(
    incoming.reduce<Record<string, Incoming[]>>((m, b) => ((m[b.assigneeName] ??= []).push(b), m), {}),
  );

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  async function start(ids: string[], kind: "batches" | "exceptions") {
    setBusy(kind);
    try {
      const r = await createReceiptAction(ids);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${r.data.code} opened — ${r.data.expected} package(s) expected`);
      router.push(`${basePath}/${r.data.id}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      {incoming.length === 0 ? (
        <EmptyState icon={Inbox} title="Nothing incoming" description="Closed pickup batches appear here until the warehouse receives them." />
      ) : (
        byAgent.map(([agent, list]) => (
          <section key={agent}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[13.5px] font-semibold">{agent}</h3>
              <button
                type="button"
                className="text-[12.5px] text-muted hover:text-fg"
                onClick={() => setSelected((prev) => new Set([...prev, ...list.map((b) => b.id)]))}
              >
                Select all {list.length}
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((b) => {
                const on = selected.has(b.id);
                return (
                  <label
                    key={b.id}
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-lg border bg-surface p-3.5 shadow-xs transition-[border-color,background-color] duration-150",
                      on ? "border-primary bg-primary-soft/40" : "border-border hover:border-border-strong",
                    )}
                  >
                    <input type="checkbox" checked={on} onChange={() => toggle(b.id)} className="mt-1 size-4 accent-[var(--primary)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono text-[12px] text-muted">{b.code}</span>
                      <span className="block truncate text-[14px] font-semibold">{b.merchantName}</span>
                      <span className="block text-[12px] text-subtle">Closed {b.closedAt ? formatDateTime(b.closedAt) : "—"}</span>
                    </span>
                    <span className="text-end">
                      <span className="tabular block text-[18px] font-semibold">{b.inbound}</span>
                      <span className="block text-[11.5px] text-muted">packages</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </section>
        ))
      )}
      <Card className="sticky bottom-3 z-10 flex flex-col gap-3 p-3.5 shadow-md sm:flex-row sm:items-center sm:justify-between">
        <div className="text-[13px]">
          {selected.size ? (
            <><span className="tabular font-semibold">{selected.size}</span> batch(es) selected · <span className="tabular font-semibold">{total}</span> packages expected</>
          ) : (
            <span className="text-muted">Select the batches being handed over now.</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy === "exceptions"} onClick={() => start([], "exceptions")}>
            <PackageCheck /> Exceptions receipt
          </Button>
          <Button disabled={!selected.size} loading={busy === "batches"} onClick={() => start([...selected], "batches")}>
            <ScanLine /> Start receiving
          </Button>
        </div>
      </Card>
    </div>
  );
}
