"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { CheckCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from "@/domain/finance-policy";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/overlays";
import { Input, Label, Select } from "@/components/ui/primitives";
import { ConfirmationDialog } from "@/components/app/form";
import { BulkBar, useSelection } from "@/components/app/table-client";
import { approveAdvanceAction, discardDraftAction, recordPaymentAction, removeFromDraftAction } from "../../actions";

function newId() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function DiscardDraft({ id }: { id: string }) {
  const router = useAppRouter();
  return (
    <ConfirmationDialog
      trigger={<Button variant="secondary"><Trash2 /> Discard draft</Button>}
      title="Discard this draft?"
      description="Nothing was posted. Its orders become eligible again and can go into a new draft."
      tone="danger"
      requireReason
      confirmLabel="Discard"
      onConfirm={async (reason) => {
        const r = await discardDraftAction(id, reason);
        if (!r.ok) return void toast.error(r.error);
        toast.success("Draft discarded");
        router.push("/accounting/advances");
      }}
    />
  );
}

/** Bulk bar on the draft's order list: take selected orders out of the draft. */
export function RemoveFromDraftBar({ id }: { id: string }) {
  const sel = useSelection();
  const router = useAppRouter();
  if (!sel) return null;
  const ids = [...sel.selected];
  return (
    <BulkBar>
      <ConfirmationDialog
        trigger={<button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium text-white/85 hover:bg-white/10 hover:text-white"><Trash2 className="size-3.5" /> Remove from draft</button>}
        title={`Remove ${ids.length} order(s) from the draft?`}
        description="They become eligible again for a later advance."
        requireReason
        confirmLabel="Remove"
        onConfirm={async (reason) => {
          const r = await removeFromDraftAction(id, ids, reason);
          if (!r.ok) return void toast.error(r.error);
          toast.success(`${r.data.removed} removed — ${r.data.remaining} left in the draft`);
          sel.clear();
          router.refresh();
        }}
      />
    </BulkBar>
  );
}

type Offset = { id: string; code: string; reason: string; remaining: string };

/** Approve (posts the journal), optionally offsetting approved adjustments. */
export function ApproveAdvance({ id, currency, offsets, dueBeforeOffsets }: { id: string; currency: string; offsets: Offset[]; dueBeforeOffsets: string }) {
  const router = useAppRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  async function submit() {
    setBusy(true);
    try {
      const chosen = Object.entries(amounts).filter(([, v]) => v.trim() !== "" && Number(v) > 0).map(([adjustmentId, amount]) => ({ adjustmentId, amount }));
      const r = await approveAdvanceAction(id, chosen);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Approved — net payable ${r.data.net} ${currency}`);
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><CheckCheck /> Approve</Button>
      </DialogTrigger>
      <DialogContent title="Approve this advance?" description={`Posts the advance to the ledger: COD to collect, what is owed to the merchant (${dueBeforeOffsets} ${currency} before offsets) and delivery-fee revenue. Approved advances cannot be edited.`}>
        {offsets.length > 0 && (
          <div className="mb-4">
            <div className="mb-1.5 text-[12.5px] font-medium">Offset approved charges (optional)</div>
            <ul className="space-y-2">
              {offsets.map((o) => (
                <li key={o.id} className="flex items-center gap-2 text-[12.5px]">
                  <span className="min-w-0 flex-1 truncate"><span className="font-mono">{o.code}</span> · {o.reason} · up to {o.remaining}</span>
                  <Input aria-label={`Offset from ${o.code}`} className="h-8 w-28" inputMode="decimal" placeholder="0" value={amounts[o.id] ?? ""} onChange={(e) => setAmounts((a) => ({ ...a, [o.id]: e.target.value }))} />
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
          <Button loading={busy} onClick={submit}>Approve and post</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Records a real payment to the merchant. The payment id makes a retry safe. */
export function RecordPayment({ id, currency, remaining, methods }: { id: string; currency: "USD" | "LBP"; remaining: string; methods: readonly PaymentMethod[] }) {
  const router = useAppRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(remaining);
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [paymentId, setPaymentId] = useState(newId);
  async function submit() {
    setBusy(true);
    try {
      const r = await recordPaymentAction(id, { amount, method, reference: reference || undefined, clientPaymentId: paymentId });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.data.replay ? "This payment was already recorded" : "Payment recorded");
      setOpen(false);
      setPaymentId(newId());
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Record payment</Button>
      </DialogTrigger>
      <DialogContent title="Record a payment to the merchant" description={`Remaining to pay: ${remaining} ${currency}. Overpayment is refused.`}>
        <div className="space-y-3">
          <div>
            <Label htmlFor="pay-amount">Amount ({currency})</Label>
            <Input id="pay-amount" className="mt-1.5" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="pay-method">Method</Label>
            <Select id="pay-method" className="mt-1.5" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {methods.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="pay-ref">Reference (receipt / transfer number)</Label>
            <Input id="pay-ref" className="mt-1.5" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
          <Button loading={busy} disabled={!amount.trim()} onClick={submit}>Record payment</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
