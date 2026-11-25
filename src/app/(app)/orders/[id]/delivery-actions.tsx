"use client";

import { useAppRouter } from "@/components/shell/use-app-router";
import { Check, RotateCcw, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { cancelOrderAction, correctDeliveryAction, rejectCancelRequestAction } from "@/app/(app)/batches/actions";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog } from "@/components/app/form";

/**
 * Operations decisions on a collected order: confirm or decline a driver's
 * cancellation request, or cancel directly (e.g. the merchant asked).
 */
export function CancelActions({ id, request, alreadyAdvanced }: { id: string; request: string | null; alreadyAdvanced: boolean }) {
  const router = useAppRouter();
  const finance = alreadyAdvanced
    ? " The merchant was already advanced for this order: it will be flagged for an accounting adjustment — nothing is reversed automatically."
    : "";
  const done = (msg: string) => {
    toast.success(msg);
    router.refresh();
  };
  if (request) {
    return (
      <>
        <ConfirmationDialog
          trigger={<Button variant="secondary"><X /> Decline request</Button>}
          title="Decline the cancellation request?"
          description={`Driver's reason: ${request}. The driver keeps trying to deliver.`}
          requireReason
          confirmLabel="Decline"
          onConfirm={async (reason) => {
            const r = await rejectCancelRequestAction(id, reason);
            if (!r.ok) return void toast.error(r.error);
            done("Request declined");
          }}
        />
        <ConfirmationDialog
          trigger={<Button variant="danger"><Check /> Confirm cancellation</Button>}
          title="Confirm the cancellation?"
          description={`Driver's reason: ${request}. The package will be returned to the merchant.${finance}`}
          tone="danger"
          requireReason
          confirmLabel="Cancel order"
          onConfirm={async (reason) => {
            const r = await cancelOrderAction(id, reason);
            if (!r.ok) return void toast.error(r.error);
            done("Order cancelled — return started");
          }}
        />
      </>
    );
  }
  return (
    <ConfirmationDialog
      trigger={<Button variant="secondary"><Undo2 /> Cancel & return</Button>}
      title="Cancel this order and return it to the merchant?"
      description={`Use this when the merchant or customer cancels. If a driver holds it, they must bring it back on their next check-in.${finance}`}
      tone="danger"
      requireReason
      confirmLabel="Cancel order"
      onConfirm={async (reason) => {
        const r = await cancelOrderAction(id, reason);
        if (!r.ok) return void toast.error(r.error);
        done("Order cancelled — return started");
      }}
    />
  );
}

/** Supervisor correction of a delivery recorded by mistake, before its cash is settled. */
export function CorrectDeliveryAction({ id, driver }: { id: string; driver: string | null }) {
  const router = useAppRouter();
  return (
    <ConfirmationDialog
      trigger={<Button variant="secondary"><RotateCcw /> Undo delivery</Button>}
      title="Undo this delivery?"
      description={`Use this only when the delivery was recorded by mistake (wrong package, customer did not receive it). The package goes back to ${driver ?? "the driver"} as out for delivery, and the cash is no longer counted as collected. The original record stays in the history.`}
      tone="danger"
      requireReason
      confirmLabel="Undo delivery"
      onConfirm={async (reason) => {
        const r = await correctDeliveryAction(id, reason);
        if (!r.ok) return void toast.error(r.error);
        toast.success("Delivery undone — back with the driver");
        router.refresh();
      }}
    />
  );
}
