"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { Truck, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { assignAction, unassignAction } from "@/app/(app)/batches/actions";
import { ConfirmationDialog } from "@/components/app/form";
import { useSelection } from "@/components/app/table-client";

const btn = "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium text-white/85 hover:bg-white/10 hover:text-white disabled:opacity-50 [&_svg]:size-3.5";

function summarise(r: { assigned: number; reassigned: number; skipped: { trackingCode: string; reason: string }[]; batchCode: string }) {
  const parts = [`${r.assigned + r.reassigned} assigned to ${r.batchCode}`];
  if (r.reassigned) parts.push(`${r.reassigned} moved from another driver`);
  if (r.skipped.length) parts.push(`${r.skipped.length} skipped`);
  return parts.join(" · ");
}

/**
 * Driver picker + Assign inside the bulk bar. Packages already in another driver's
 * run are only moved after a reason is given (second step).
 */
export function AssignBar({ drivers }: { drivers: { id: string; name: string; load: number }[] }) {
  const sel = useSelection();
  const router = useAppRouter();
  const [driver, setDriver] = useState("");
  const [busy, setBusy] = useState(false);
  const [needReason, setNeedReason] = useState<string[]>([]);
  if (!sel) return null;
  const ids = [...sel.selected];

  async function assign(orderIds: string[], reassignReason?: string) {
    setBusy(true);
    try {
      const r = await assignAction({ driverId: driver, orderIds, reassignReason });
      if (!r.ok) return void toast.error(r.error);
      const blocked = r.data.skipped.filter((s) => s.reason.includes("give a reason"));
      const other = r.data.skipped.filter((s) => !s.reason.includes("give a reason"));
      if (r.data.assigned + r.data.reassigned > 0) toast.success(summarise({ ...r.data, skipped: other }));
      for (const s of other.slice(0, 3)) toast.warning(`${s.trackingCode}: ${s.reason}`);
      if (blocked.length && !reassignReason) {
        setNeedReason(blocked.map((b) => b.trackingCode));
        return;
      }
      sel!.clear();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <select
        value={driver}
        onChange={(e) => setDriver(e.target.value)}
        aria-label="Driver"
        className="h-8 max-w-[11rem] rounded-md border border-white/15 bg-white/5 px-2 text-[12.5px] text-white focus:outline-none"
      >
        <option value="" className="text-black">Choose driver…</option>
        {drivers.map((d) => (
          <option key={d.id} value={d.id} className="text-black">{d.name} ({d.load})</option>
        ))}
      </select>
      <button type="button" className={btn} disabled={!driver || busy} onClick={() => assign(ids)}>
        <Truck /> Assign
      </button>
      {needReason.length > 0 && (
        <ConfirmationDialog
          trigger={<button type="button" className={btn}>Reassign {needReason.length}…</button>}
          title={`Move ${needReason.length} package(s) from another driver?`}
          description={`${needReason.slice(0, 6).join(", ")}${needReason.length > 6 ? "…" : ""} are assigned to another driver's run and have not been loaded. The move is recorded with your reason.`}
          requireReason
          confirmLabel="Reassign"
          onConfirm={async (reason) => {
            await assign(ids, reason);
            setNeedReason([]);
          }}
        />
      )}
    </div>
  );
}

/** Takes assigned-but-not-loaded packages out of their run. */
export function UnassignButton() {
  const sel = useSelection();
  const router = useAppRouter();
  if (!sel) return null;
  const ids = [...sel.selected];
  return (
    <ConfirmationDialog
      trigger={<button type="button" className={btn}><Undo2 /> Unassign</button>}
      title={`Unassign ${ids.length} package(s)?`}
      description="They stay in the warehouse and can be assigned again. Packages already loaded are skipped — scan them back with a return check-in."
      requireReason
      confirmLabel="Unassign"
      onConfirm={async (reason) => {
        const r = await unassignAction({ orderIds: ids, reason });
        if (!r.ok) return void toast.error(r.error);
        toast.success(`${r.data.removed} unassigned${r.data.skipped.length ? ` · ${r.data.skipped.length} skipped` : ""}`);
        sel.clear();
        router.refresh();
      }}
    />
  );
}
