"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { CheckCheck, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Money } from "@/domain/money";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Input, Label, Textarea } from "@/components/ui/primitives";
import { ConfirmationDialog } from "@/components/app/form";
import { confirmSettlementAction, voidSettlementAction } from "../../actions";

/**
 * Cash count: the accountant enters what the driver hands over and sees the
 * difference before confirming. Confirming posts, so it is locked while posting is off.
 */
export function CashCount({ id, currency, expected, enabled, canConfirm }: { id: string; currency: "USD" | "LBP"; expected: string; enabled: boolean; canConfirm: boolean }) {
  const router = useAppRouter();
  const [received, setReceived] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  let diff: Money | null = null;
  let invalid = false;
  if (received.trim()) {
    try {
      diff = Money.parse(received, currency).minus(Money.of(expected, currency));
    } catch {
      invalid = true;
    }
  }
  const needNote = diff !== null && !diff.isZero();
  return (
    <Card>
      <CardHeader title="Cash count" description={`Expected ${Money.of(expected, currency).format()}`} />
      <div className="space-y-3 p-4">
        <div>
          <Label htmlFor="cash-received">Cash received ({currency})</Label>
          <Input id="cash-received" className="mt-1.5 h-11 text-[17px] font-semibold" inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} placeholder={expected} />
          {invalid && <p className="mt-1 text-[12px] text-danger-fg">Enter a valid amount ({currency === "LBP" ? "no decimals" : "at most 2 decimals"})</p>}
        </div>
        {diff && (
          <div className={`rounded-md px-3 py-2 text-[13px] ${diff.isZero() ? "bg-success-soft text-success-fg" : diff.isNegative() ? "bg-danger-soft text-danger-fg" : "bg-warning-soft text-warning-fg"}`}>
            {diff.isZero() ? "Matches the expected cash." : diff.isNegative() ? `Shortage of ${diff.negate().format()} — it stays owed by the driver (proposed rule, question #7).` : `Overage of ${diff.format()}.`}
          </div>
        )}
        <div>
          <Label htmlFor="cash-note">Note {needNote ? "(required)" : "(optional)"}</Label>
          <Textarea id="cash-note" className="mt-1.5" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        {!enabled ? (
          <p className="flex items-start gap-2 rounded-md bg-surface-2 px-3 py-2 text-[12.5px] text-muted"><Lock className="mt-0.5 size-4 shrink-0" />Confirming posts the cash to the ledger and is switched off until the financial policies are confirmed. The count above is a preview only.</p>
        ) : canConfirm ? (
          <Button
            className="w-full"
            loading={busy}
            disabled={!diff || invalid || (needNote && note.trim().length < 3)}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await confirmSettlementAction(id, received, note);
                if (!r.ok) return void toast.error(r.error);
                toast.success("Settlement confirmed");
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
          >
            <CheckCheck /> Confirm settlement
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

export function VoidSettlement({ id }: { id: string }) {
  const router = useAppRouter();
  return (
    <ConfirmationDialog
      trigger={<Button variant="secondary"><Trash2 /> Void</Button>}
      title="Void this settlement?"
      description="Nothing was posted. Its deliveries become available for a new settlement."
      tone="danger"
      requireReason
      confirmLabel="Void"
      onConfirm={async (reason) => {
        const r = await voidSettlementAction(id, reason);
        if (!r.ok) return void toast.error(r.error);
        toast.success("Settlement voided");
        router.push("/accounting/settlements");
      }}
    />
  );
}
