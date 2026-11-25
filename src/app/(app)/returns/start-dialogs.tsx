"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { PackageOpen, Store } from "lucide-react";
import { toast } from "sonner";
import { createMerchantReturnAction, createReturnReceiptAction } from "@/app/(app)/batches/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/overlays";
import { Label, Select } from "@/components/ui/primitives";

type Opt = { id: string; name: string; count: number; openBatchId?: string | null };

/** Opens a return check-in for a driver: everything they hold that was not delivered. */
export function StartCheckIn({ drivers }: { drivers: Opt[] }) {
  const router = useAppRouter();
  const [open, setOpen] = useState(false);
  const [driver, setDriver] = useState("");
  const [busy, setBusy] = useState(false);
  const chosen = drivers.find((d) => d.id === driver);
  async function submit() {
    if (chosen?.openBatchId) return router.push(`/returns/receive/${chosen.openBatchId}`);
    setBusy(true);
    try {
      const r = await createReturnReceiptAction(driver);
      if (!r.ok) {
        if (r.existingId) return router.push(`/returns/receive/${r.existingId}`);
        return void toast.error(r.error);
      }
      router.push(`/returns/receive/${r.data.id}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><PackageOpen /> Driver check-in</Button>
      </DialogTrigger>
      <DialogContent title="Driver check-in" description="Scan back everything the driver did not deliver: cancelled returns, failed and postponed packages.">
        <Label htmlFor="ci-driver">Driver</Label>
        <Select id="ci-driver" className="mt-1.5" value={driver} onChange={(e) => setDriver(e.target.value)}>
          <option value="">Choose driver…</option>
          {drivers.map((d) => (
            <option key={d.id} value={d.id}>{d.name} — {d.count} package{d.count === 1 ? "" : "s"} held{d.openBatchId ? " (check-in open)" : ""}</option>
          ))}
        </Select>
        <div className="mt-4 flex justify-end gap-2">
          <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
          <Button loading={busy} disabled={!driver} onClick={submit}>{chosen?.openBatchId ? "Continue check-in" : "Start check-in"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Opens a handover of a merchant's returned packages. */
export function StartHandover({ merchants, employees, self }: { merchants: Opt[]; employees: { id: string; name: string }[]; self?: { id: string; name: string } }) {
  const router = useAppRouter();
  const [open, setOpen] = useState(false);
  const [merchant, setMerchant] = useState("");
  const [assignee, setAssignee] = useState(self?.id ?? "");
  const [busy, setBusy] = useState(false);
  const chosen = merchants.find((m) => m.id === merchant);
  async function submit() {
    if (chosen?.openBatchId) return router.push(`/returns/handover/${chosen.openBatchId}`);
    setBusy(true);
    try {
      const r = await createMerchantReturnAction({ merchantId: merchant, assigneeId: assignee });
      if (!r.ok) {
        if (r.existingId) return router.push(`/returns/handover/${r.existingId}`);
        return void toast.error(r.error);
      }
      router.push(`/returns/handover/${r.data.id}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary"><Store /> Merchant handover</Button>
      </DialogTrigger>
      <DialogContent title="Hand returns back to a merchant" description="Lists the merchant's cancelled packages waiting in the warehouse. Each one is scanned as it is handed over.">
        <Label htmlFor="ho-merchant">Merchant</Label>
        <Select id="ho-merchant" className="mt-1.5" value={merchant} onChange={(e) => setMerchant(e.target.value)}>
          <option value="">Choose merchant…</option>
          {merchants.map((m) => (
            <option key={m.id} value={m.id}>{m.name} — {m.count} to return{m.openBatchId ? " (handover open)" : ""}</option>
          ))}
        </Select>
        {!self && (
          <>
            <Label htmlFor="ho-assignee" className="mt-3 block">Handed over by</Label>
            <Select id="ho-assignee" className="mt-1.5" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">Choose employee…</option>
              {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </Select>
          </>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <DialogClose asChild><Button variant="secondary">Cancel</Button></DialogClose>
          <Button loading={busy} disabled={!merchant || (!assignee && !chosen?.openBatchId)} onClick={submit}>{chosen?.openBatchId ? "Continue handover" : "Start handover"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
