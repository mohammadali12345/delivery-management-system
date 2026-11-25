"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { Check, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { ADJUSTMENT_TYPE_LABEL } from "@/lib/labels";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger, Tip } from "@/components/ui/overlays";
import { Input, Label, Select, Textarea } from "@/components/ui/primitives";
import { ConfirmationDialog } from "@/components/app/form";
import { approveAdjustmentAction, rejectAdjustmentAction, requestAdjustmentAction } from "../actions";

type Type = keyof typeof ADJUSTMENT_TYPE_LABEL;
const COUNTERS = { COD_CLEARING: "COD clearing", REVENUE_DELIVERY: "Delivery fee revenue", REVENUE_RETURN: "Return fee revenue", WRITE_OFF: "Write-off (expense)" } as const;

export function RequestAdjustment({ merchants, preset }: { merchants: { id: string; name: string }[]; preset?: { merchantId: string; currency: "USD" | "LBP"; orderId: string; tracking: string; type: Type; label?: string } }) {
  const router = useAppRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [merchantId, setMerchant] = useState(preset?.merchantId ?? "");
  const [currency, setCurrency] = useState<"USD" | "LBP">(preset?.currency ?? "USD");
  const [type, setType] = useState<Type>(preset?.type ?? "MANUAL_CHARGE");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [counter, setCounter] = useState<keyof typeof COUNTERS | "">("");
  const manual = type === "MANUAL_CHARGE" || type === "MANUAL_CREDIT";
  async function submit() {
    setBusy(true);
    try {
      const r = await requestAdjustmentAction({ merchantId, currency, type, amount, reason, orderId: preset?.orderId, counterAccount: manual && counter ? counter : undefined });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${r.data.code} requested — waiting for approval`);
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {preset ? <Button size="sm" variant="secondary">{preset.label ?? "Request adjustment"}</Button> : <Button><Plus /> Request adjustment</Button>}
      </DialogTrigger>
      <DialogContent title="Request a merchant adjustment" description={preset ? `For order ${preset.tracking}. A request moves no money; a different person approves it.` : "A request moves no money; a different person approves it."}>
        <div className="space-y-3">
          {!preset && (
            <div className="grid grid-cols-[1fr_7rem] gap-2">
              <div>
                <Label htmlFor="adj-merchant">Merchant</Label>
                <Select id="adj-merchant" className="mt-1.5" value={merchantId} onChange={(e) => setMerchant(e.target.value)}>
                  <option value="">Choose…</option>
                  {merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="adj-currency">Currency</Label>
                <Select id="adj-currency" className="mt-1.5" value={currency} onChange={(e) => setCurrency(e.target.value as "USD" | "LBP")}>
                  <option value="USD">USD</option>
                  <option value="LBP">LBP</option>
                </Select>
              </div>
            </div>
          )}
          <div>
            <Label htmlFor="adj-type">Type</Label>
            <Select id="adj-type" className="mt-1.5" value={type} onChange={(e) => setType(e.target.value as Type)}>
              {Object.entries(ADJUSTMENT_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <p className="mt-1 text-[12px] text-muted">{type === "MANUAL_CREDIT" ? "The company owes the merchant this amount." : "The merchant owes the company this amount."}</p>
          </div>
          {manual && (
            <div>
              <Label htmlFor="adj-counter">Posted against</Label>
              <Select id="adj-counter" className="mt-1.5" value={counter} onChange={(e) => setCounter(e.target.value as keyof typeof COUNTERS)}>
                <option value="">Choose…</option>
                {Object.entries(COUNTERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </div>
          )}
          <div>
            <Label htmlFor="adj-amount">Amount ({currency})</Label>
            <Input id="adj-amount" className="mt-1.5" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="adj-reason">Reason</Label>
            <Textarea id="adj-reason" className="mt-1.5" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
          <Button loading={busy} disabled={!merchantId || !amount.trim() || reason.trim().length < 3 || (manual && !counter)} onClick={submit}>Request</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DecideAdjustment({ id, code, canApprove, ownRequest }: { id: string; code: string; canApprove: boolean; ownRequest: boolean }) {
  const router = useAppRouter();
  if (ownRequest) return <span className="text-[12px] text-subtle">Your request — another approver decides</span>;
  return (
    <span className="flex justify-end gap-1.5">
      <ConfirmationDialog
        trigger={<Button size="sm" variant="secondary"><X /> Reject</Button>}
        title={`Reject ${code}?`}
        requireReason
        tone="danger"
        confirmLabel="Reject"
        onConfirm={async (note) => {
          const r = await rejectAdjustmentAction(id, note);
          if (!r.ok) return void toast.error(r.error);
          toast.success(`${code} rejected`);
          router.refresh();
        }}
      />
      {canApprove ? (
        <ConfirmationDialog
          trigger={<Button size="sm"><Check /> Approve</Button>}
          title={`Approve ${code}?`}
          description="Posts the adjustment to the merchant's account. It can then be offset against a future advance."
          confirmLabel="Approve and post"
          onConfirm={async (note) => {
            const r = await approveAdjustmentAction(id, note);
            if (!r.ok) return void toast.error(r.error);
            toast.success(`${code} approved`);
            router.refresh();
          }}
        />
      ) : (
        <Tip content="Approving posts money and is switched off until the financial policies are confirmed">
          <span><Button size="sm" disabled><Check /> Approve</Button></span>
        </Tip>
      )}
    </span>
  );
}
