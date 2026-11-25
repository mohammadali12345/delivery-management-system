"use client";
// Waybill batch picker for the warehouse. Same behaviour as the current StartReceipt
// (same server action, same selection rules); only the layout changes: full-width rows
// that never truncate the batch code, grouped by pickup employee, and a sticky bar
// with the selection total and the two actions.
import { useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { Inbox, PackageCheck, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { cn, formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { createReceiptAction } from "@/app/(app)/batches/actions";
import { plural } from "./format";
import { Empty } from "./ui";

type Incoming = { id: string; code: string; merchantName: string; assigneeName: string; closedAt: string | null; inbound: number };

export function StartReceiptV2({ incoming, basePath }: { incoming: Incoming[]; basePath: string }) {
  const router = useAppRouter();
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<"batches" | "exceptions" | null>(null);
  const chosen = incoming.filter((b) => selected.has(b.id));
  const total = chosen.reduce((a, b) => a + b.inbound, 0);
  const byAgent = Object.entries(incoming.reduce<Record<string, Incoming[]>>((m, b) => ((m[b.assigneeName] ??= []).push(b), m), {}));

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
      toast.success(`${r.data.code} opened · ${plural(r.data.expected, "package")} expected`);
      router.push(`${basePath}/${r.data.id}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      {incoming.length === 0 ? (
        <Empty icon={Inbox} title="Nothing incoming">Closed pickup batches appear here until the warehouse receives them</Empty>
      ) : (
        <div className="space-y-5">
          {byAgent.map(([agent, list]) => {
            const all = list.every((b) => selected.has(b.id));
            return (
              <section key={agent} aria-label={`Batches from ${agent}`}>
                <div className="mb-1.5 flex items-center justify-between gap-3">
                  <h3 className="text-body font-semibold">{agent} <span className="font-normal text-subtle">· {plural(list.reduce((a, b) => a + b.inbound, 0), "package")}</span></h3>
                  <button
                    type="button"
                    className="text-meta font-medium text-muted transition-colors hover:text-fg"
                    onClick={() => setSelected((prev) => {
                      const next = new Set(prev);
                      for (const b of list) {
                        if (all) next.delete(b.id);
                        else next.add(b.id);
                      }
                      return next;
                    })}
                  >
                    {all ? "Clear" : `Select all ${list.length}`}
                  </button>
                </div>
                <ul className="overflow-hidden rounded-[var(--r-md)] border border-border">
                  {list.map((b) => {
                    const on = selected.has(b.id);
                    return (
                      <li key={b.id} className="border-t border-border first:border-t-0">
                        <label className={cn("flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors duration-100 sm:px-4", on ? "bg-primary-soft/60" : "bg-surface hover:bg-surface-2")}>
                          <input type="checkbox" checked={on} onChange={() => toggle(b.id)} className="size-4 shrink-0 accent-[var(--primary)]" />
                          <span className="grid min-w-0 flex-1 gap-x-4 gap-y-0.5 sm:grid-cols-[minmax(150px,auto)_1fr_auto] sm:items-center">
                            <span className="wb-code whitespace-nowrap text-body font-medium">{b.code}</span>
                            <span className="truncate text-body text-fg">{b.merchantName}</span>
                            <span className="wb-num text-meta text-subtle">Closed {b.closedAt ? formatDateTime(b.closedAt) : "—"}</span>
                          </span>
                          <span className="wb-num shrink-0 text-end text-body"><span className="font-semibold">{b.inbound}</span> <span className="text-subtle">{b.inbound === 1 ? "package" : "packages"}</span></span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      <div className="sticky bottom-3 z-10 mt-4 flex flex-col gap-2.5 rounded-[var(--r-lg)] border border-border bg-surface p-3 shadow-[var(--highlight),var(--shadow-md)] sm:flex-row sm:items-center sm:justify-between sm:px-4">
        <div className="text-body" aria-live="polite">
          {selected.size ? (
            <><span className="wb-num font-semibold">{plural(selected.size, "batch", "batches")}</span> selected · <span className="wb-num font-semibold">{plural(total, "package")}</span> expected</>
          ) : (
            <span className="text-muted">Select the batches being handed over now</span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button variant="secondary" loading={busy === "exceptions"} onClick={() => start([], "exceptions")}>
            <PackageCheck /> Exceptions receipt
          </Button>
          <Button disabled={!selected.size} loading={busy === "batches"} onClick={() => start([...selected], "batches")}>
            <ScanLine /> Start receiving
          </Button>
        </div>
      </div>
    </div>
  );
}
