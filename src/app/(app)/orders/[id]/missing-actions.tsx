"use client";

import { useAppRouter } from "@/components/shell/use-app-router";
import { PackageCheck, PackageX } from "lucide-react";
import { toast } from "sonner";
import { markFoundAction, markLostAction } from "@/app/(app)/batches/actions";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog } from "@/components/app/form";

/** Supervisor decisions on a missing package: found in the warehouse, or lost. */
export function MissingActions({ id, holder, alreadyAdvanced }: { id: string; holder: string | null; alreadyAdvanced: boolean }) {
  const router = useAppRouter();
  const done = (msg: string) => {
    toast.success(msg);
    router.refresh();
  };
  return (
    <>
      <ConfirmationDialog
        trigger={<Button variant="secondary"><PackageCheck /> Mark found</Button>}
        title="Mark this package as found in the warehouse?"
        description="Only when you have the package in the warehouse now. If you can, scan it in a warehouse receipt or driver check-in instead — that records it as found automatically."
        requireReason
        confirmLabel="Mark found"
        onConfirm={async (reason) => {
          const r = await markFoundAction(id, reason);
          if (!r.ok) return void toast.error(r.error);
          done("Package marked found — back in the warehouse");
        }}
      />
      <ConfirmationDialog
        trigger={<Button variant="danger"><PackageX /> Declare lost</Button>}
        title="Declare this package lost?"
        description={`This is final: the order closes as lost${holder ? ` and stays attributed to ${holder}` : ""}.${alreadyAdvanced ? " The merchant was already advanced for it: it will be flagged for an accounting adjustment — nothing is reversed automatically." : ""}`}
        tone="danger"
        requireReason
        confirmLabel="Declare lost"
        onConfirm={async (reason) => {
          const r = await markLostAction(id, reason);
          if (!r.ok) return void toast.error(r.error);
          done("Package declared lost");
        }}
      />
    </>
  );
}
