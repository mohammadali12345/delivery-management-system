"use client";
// Records a payment that settles a carried balance (driver shortage repaid,
// merchant repays what they owe, merchant credit paid out). The server re-checks
// permissions, the posting switch and the limit.
import { useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { toast } from "sonner";
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from "@/domain/finance-policy";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/overlays";
import { Input, Label, Select } from "@/components/ui/primitives";
import { recordBalancePaymentAction } from "./actions";
import { LockedButton } from "./finance-buttons";

type Kind = "DRIVER_REPAYMENT" | "MERCHANT_REPAYMENT" | "MERCHANT_PAYOUT";

const TEXT: Record<Kind, { button: string; title: string; limit: string }> = {
  DRIVER_REPAYMENT: { button: "Record repayment", title: "Cash repaid by the driver", limit: "Carried balance" },
  MERCHANT_REPAYMENT: { button: "Record payment received", title: "Payment received from the merchant", limit: "The merchant owes" },
  MERCHANT_PAYOUT: { button: "Pay merchant credit", title: "Pay the merchant's credit", limit: "Owed outside advances" },
};

function newId() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function BalancePaymentButton({
  kind, partyId, partyName, currency, limit, methods, enabled,
}: { kind: Kind; partyId: string; partyName: string; currency: "USD" | "LBP"; limit: string; methods: readonly PaymentMethod[]; enabled: boolean }) {
  const router = useAppRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(limit);
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [paymentId, setPaymentId] = useState(newId);
  const t = TEXT[kind];
  if (!enabled) return <LockedButton label={t.button} />;

  async function submit() {
    setBusy(true);
    try {
      const r = await recordBalancePaymentAction({ kind, partyId, currency, amount, method, reference: reference || undefined, note, clientPaymentId: paymentId });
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
        <Button size="sm" variant="secondary">{t.button}</Button>
      </DialogTrigger>
      <DialogContent title={`${t.title} — ${partyName}`} description={`${t.limit}: ${limit} ${currency}. A payment can only reduce this balance.`}>
        <div className="space-y-3">
          <div>
            <Label htmlFor="bp-amount">Amount ({currency})</Label>
            <Input id="bp-amount" className="mt-1.5" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="bp-method">Method</Label>
            <Select id="bp-method" className="mt-1.5" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {methods.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>)}
            </Select>
          </div>
          <div>
            <Label htmlFor="bp-ref">Reference (receipt / transfer number)</Label>
            <Input id="bp-ref" className="mt-1.5" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="bp-note">Note</Label>
            <Input id="bp-note" className="mt-1.5" placeholder="What this payment is for" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
          <Button loading={busy} disabled={!amount.trim() || note.trim().length < 3} onClick={submit}>Record</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
