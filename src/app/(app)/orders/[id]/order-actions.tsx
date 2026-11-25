"use client";

import Link from "next/link";
import { useAppRouter } from "@/components/shell/use-app-router";
import { Ban, Check, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog } from "@/components/app/form";
import { validateOrderAction, voidOrdersAction } from "../actions";

export function OrderActions({ id, canEdit, canVoid, pendingValidation }: { id: string; canEdit: boolean; canVoid: boolean; pendingValidation: boolean }) {
  const router = useAppRouter();
  return (
    <>
      {pendingValidation && (
        <>
          <ConfirmationDialog
            trigger={<Button variant="secondary"><X /> Reject</Button>}
            title="Reject this order?"
            description="The merchant submitted it for validation. Rejected orders are kept for the record."
            tone="danger"
            requireReason
            confirmLabel="Reject"
            onConfirm={async (reason) => {
              const r = await validateOrderAction(id, false, reason);
              if (!r.ok) return void toast.error(r.error);
              toast.success("Order rejected");
              router.refresh();
            }}
          />
          <ConfirmationDialog
            trigger={<Button><Check /> Validate</Button>}
            title="Validate this order?"
            description="It becomes a registered order, expected at the next pickup."
            confirmLabel="Validate"
            onConfirm={async () => {
              const r = await validateOrderAction(id, true);
              if (!r.ok) return void toast.error(r.error);
              toast.success("Order validated");
              router.refresh();
            }}
          />
        </>
      )}
      {canVoid && (
        <ConfirmationDialog
          trigger={<Button variant="secondary"><Ban /> Void</Button>}
          title="Void this order?"
          description="Only possible before pickup. It is removed from any open pickup list; nothing financial is affected."
          tone="danger"
          requireReason
          confirmLabel="Void order"
          onConfirm={async (reason) => {
            const r = await voidOrdersAction([id], reason);
            if (!r.ok) return void toast.error(r.error);
            if (!r.voided) return void toast.error("This order can no longer be voided");
            toast.success("Order voided");
            router.refresh();
          }}
        />
      )}
      {canEdit && (
        <Button asChild variant="secondary">
          <Link href={`/orders/${id}/edit`}><Pencil /> Edit</Link>
        </Button>
      )}
    </>
  );
}
