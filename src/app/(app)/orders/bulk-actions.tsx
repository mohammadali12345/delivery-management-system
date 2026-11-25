"use client";

import { useAppRouter } from "@/components/shell/use-app-router";
import { Ban, Download } from "lucide-react";
import { toast } from "sonner";
import { ConfirmationDialog } from "@/components/app/form";
import { useSelection } from "@/components/app/table-client";
import { voidOrdersAction } from "./actions";

const btn = "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium text-white/85 hover:bg-white/10 hover:text-white [&_svg]:size-3.5";

/** Bulk actions that are safe on any selection: export, and void (only applied to never-collected orders). */
export function OrderBulkActions({ canVoid }: { canVoid: boolean }) {
  const sel = useSelection();
  const router = useAppRouter();
  if (!sel) return null;
  const ids = [...sel.selected];
  return (
    <>
      <a className={btn} href={`/orders/export?ids=${ids.join(",")}`} download>
        <Download /> Export CSV
      </a>
      {canVoid && (
        <ConfirmationDialog
          trigger={<button type="button" className={btn}><Ban /> Void</button>}
          title={`Void ${ids.length} order(s)?`}
          description="Only orders still pending pickup at the merchant are voided; any others in the selection are skipped."
          tone="danger"
          requireReason
          confirmLabel="Void"
          onConfirm={async (reason) => {
            const r = await voidOrdersAction(ids, reason);
            if (!r.ok) return void toast.error(r.error);
            toast.success(`${r.voided} voided${r.skipped ? ` · ${r.skipped} skipped (already collected or final)` : ""}`);
            sel.clear();
            router.refresh();
          }}
        />
      )}
    </>
  );
}
