"use client";

import { useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { ArrowRight, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label, Select, Textarea } from "@/components/ui/primitives";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/overlays";
import { SearchSelect } from "@/components/ui/search-select";
import { createPickupAction } from "../batches/actions";

type MerchantOption = { id: string; name: string; code: string; ready: number; openBatch: { id: string; code: string } | null };

export function NewPickupDialog({
  merchants,
  employees,
  self,
}: {
  merchants: MerchantOption[];
  employees: { id: string; name: string }[];
  /** Set for pickup employees: they can only open batches for themselves. */
  self?: { id: string; name: string };
}) {
  const router = useAppRouter();
  const [open, setOpen] = useState(false);
  const [merchantId, setMerchantId] = useState("");
  const [assigneeId, setAssigneeId] = useState(self?.id ?? employees[0]?.id ?? "");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const merchant = merchants.find((m) => m.id === merchantId);

  async function submit() {
    setBusy(true);
    try {
      const r = await createPickupAction({ merchantId, assigneeId, notes });
      if (!r.ok) {
        if (r.existingId) {
          const id = r.existingId;
          toast.error(r.error, { action: { label: "Open it", onClick: () => router.push(`/pickup/${id}`) } });
        } else toast.error(r.error);
        return;
      }
      toast.success(`${r.data.code} opened with ${r.data.expected} expected package(s)`);
      setOpen(false);
      router.push(`/pickup/${r.data.id}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><Plus /> New pickup batch</Button>
      </DialogTrigger>
      <DialogContent title="New pickup batch" description="The batch expects every registered order of this merchant that is not already in an open pickup.">
        <div className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pk-merchant">Merchant</Label>
            <SearchSelect
              id="pk-merchant"
              value={merchantId}
              onChange={setMerchantId}
              placeholder="Search merchants…"
              options={merchants.map((m) => ({
                value: m.id,
                label: m.name,
                hint: m.openBatch ? `open: ${m.openBatch.code}` : `${m.ready} ready`,
              }))}
            />
            {merchant && !merchant.openBatch && (
              <p className="text-[12px] text-muted">{merchant.ready ? `${merchant.ready} package(s) will be expected.` : "No registered packages waiting — unregistered ones can still be scanned and flagged."}</p>
            )}
          </div>
          {merchant?.openBatch ? (
            <div className="flex items-center justify-between gap-3 rounded-md border border-warning/40 bg-warning-soft px-3 py-2.5 text-[12.5px] text-warning-fg">
              <span>This merchant already has an open batch ({merchant.openBatch.code}).</span>
              <Button size="sm" variant="secondary" onClick={() => router.push(`/pickup/${merchant.openBatch!.id}`)}>
                Open <ArrowRight className="rtl-flip" />
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pk-assignee">Pickup employee</Label>
                {self ? (
                  <div className="flex h-9 items-center rounded-md border border-border bg-surface-2 px-3 text-[13.5px]">{self.name} (you)</div>
                ) : (
                  <Select id="pk-assignee" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>{e.name}</option>
                    ))}
                  </Select>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pk-notes">Notes <span className="font-normal text-muted">(optional)</span></Label>
                <Textarea id="pk-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Collect before 2 PM, ask for Rami" />
              </div>
            </>
          )}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="secondary">Cancel</Button>
          </DialogClose>
          {!merchant?.openBatch && (
            <Button loading={busy} disabled={!merchantId || !assigneeId} onClick={submit}>
              Open batch
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
