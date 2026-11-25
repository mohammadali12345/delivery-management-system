"use client";
// Driver delivery actions. Each submission carries a client action id that is kept
// until the server answers, so a retry after a dropped connection replays the same
// action instead of recording it twice.
import { useRef, useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { CircleCheck, Clock, RotateCcw, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { deliveryOutcomeAction } from "@/app/(app)/batches/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/overlays";
import { Input, Label, Select, Textarea } from "@/components/ui/primitives";

type Outcome = "DELIVERED" | "FAILED" | "POSTPONED" | "CANCEL_REQUESTED";

function newId() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

function tomorrow() {
  const d = new Date(Date.now() + 86_400_000);
  return d.toISOString().slice(0, 10);
}

const TITLES: Record<Outcome, { title: string; description: string; confirm: string }> = {
  DELIVERED: { title: "Delivered", description: "Confirm the cash you received from the recipient.", confirm: "Confirm delivery" },
  FAILED: { title: "Could not deliver", description: "The package stays with you. Bring it back on your check-in unless operations tell you otherwise.", confirm: "Record attempt" },
  POSTPONED: { title: "Postpone", description: "The customer asked for another day.", confirm: "Postpone" },
  CANCEL_REQUESTED: { title: "Request cancellation", description: "Operations will confirm. Until then keep the package and do not hand it to anyone.", confirm: "Send request" },
};

export function DeliveryPanel(props: {
  orderId: string;
  cod: string;
  currency: "USD" | "LBP";
  cancelRequested: boolean;
  reasons: { failed: readonly string[]; cancel: readonly string[]; codDiff: readonly string[] };
}) {
  const router = useAppRouter();
  const [open, setOpen] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(props.cod);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(tomorrow());
  const actionId = useRef<string | null>(null);

  const differs = open === "DELIVERED" && amount.trim() !== "" && Number(amount.replaceAll(",", "")) !== Number(props.cod);
  const reasons = open === "FAILED" || open === "POSTPONED" ? props.reasons.failed : open === "CANCEL_REQUESTED" ? props.reasons.cancel : props.reasons.codDiff;
  const needReason = open !== "DELIVERED" || differs;
  const valid =
    (!needReason || reason !== "") &&
    (reason !== "Other" || note.trim().length >= 3) &&
    (open !== "DELIVERED" || amount.trim() !== "") &&
    (open !== "POSTPONED" || date !== "");

  function start(o: Outcome) {
    actionId.current = newId();
    setReason("");
    setNote("");
    setAmount(props.cod);
    setOpen(o);
  }

  async function submit() {
    if (!open) return;
    setBusy(true);
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const r = await deliveryOutcomeAction({
            orderId: props.orderId,
            clientActionId: actionId.current!,
            outcome: open,
            reason: needReason ? reason : undefined,
            note: note.trim() || undefined,
            codCollected: open === "DELIVERED" ? amount.trim() : undefined,
            postponedUntil: open === "POSTPONED" ? date : undefined,
          });
          if (!r.ok) return void toast.error(r.error);
          toast.success(open === "DELIVERED" ? (r.data.codDiscrepancy ? "Delivered — amount difference sent for review" : "Delivered") : open === "CANCEL_REQUESTED" ? "Request sent to operations" : "Saved");
          setOpen(null);
          router.refresh();
          return;
        } catch {
          // Connection dropped: retry with the same action id (the server replays it).
          if (attempt >= 3) return void toast.error("No connection — check your signal and try again");
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        }
      }
    } finally {
      setBusy(false);
    }
  }

  const t = open ? TITLES[open] : null;
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => start("DELIVERED")} className="col-span-2 flex h-14 items-center justify-center gap-2 rounded-xl bg-success text-[15px] font-semibold text-white active:brightness-95"><CircleCheck className="size-5" />Delivered</button>
        <button onClick={() => start("FAILED")} className="flex h-14 items-center justify-center gap-2 rounded-xl border border-border bg-surface text-[14px] font-semibold active:bg-surface-2"><RotateCcw className="size-5" />Not delivered</button>
        <button onClick={() => start("POSTPONED")} className="flex h-14 items-center justify-center gap-2 rounded-xl border border-border bg-surface text-[14px] font-semibold active:bg-surface-2"><Clock className="size-5" />Postpone</button>
        <button
          onClick={() => start("CANCEL_REQUESTED")}
          disabled={props.cancelRequested}
          className="col-span-2 flex h-12 items-center justify-center gap-2 rounded-xl border border-border bg-surface text-[13.5px] font-semibold text-danger-fg active:bg-surface-2 disabled:opacity-50"
        >
          <Undo2 className="size-5" />{props.cancelRequested ? "Cancellation requested — waiting for operations" : "Customer refuses / cancel"}
        </button>
      </div>

      <Dialog open={open !== null} onOpenChange={(v) => !v && !busy && setOpen(null)}>
        {t && (
          <DialogContent title={t.title} description={t.description}>
            <div className="space-y-3">
              {open === "DELIVERED" && (
                <div>
                  <Label htmlFor="dl-amount">Cash received ({props.currency})</Label>
                  <Input id="dl-amount" inputMode="decimal" className="mt-1.5 h-12 text-[18px] font-semibold" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  <p className="mt-1 text-[12px] text-muted">Expected: {props.cod} {props.currency}. If you received a different amount, enter it and choose why.</p>
                </div>
              )}
              {open === "POSTPONED" && (
                <div>
                  <Label htmlFor="dl-date">New delivery date</Label>
                  <Input id="dl-date" type="date" className="mt-1.5 h-11" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} />
                </div>
              )}
              {needReason && (
                <div>
                  <Label htmlFor="dl-reason">{open === "DELIVERED" ? "Why is the amount different?" : "Reason"}</Label>
                  <Select id="dl-reason" className="mt-1.5 h-11" value={reason} onChange={(e) => setReason(e.target.value)}>
                    <option value="">Choose…</option>
                    {reasons.map((r) => <option key={r} value={r}>{r}</option>)}
                  </Select>
                </div>
              )}
              <div>
                <Label htmlFor="dl-note">Note {reason === "Other" ? "(required)" : "(optional)"}</Label>
                <Textarea id="dl-note" className="mt-1.5" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <DialogClose asChild><Button variant="secondary" disabled={busy}>Back</Button></DialogClose>
              <Button loading={busy} disabled={!valid} onClick={submit} variant={open === "CANCEL_REQUESTED" ? "danger" : "primary"}>{t.confirm}</Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
