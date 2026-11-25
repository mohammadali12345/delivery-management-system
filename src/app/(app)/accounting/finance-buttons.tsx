"use client";
// Client buttons for the accounting screens. Every action goes to a server action
// that re-checks permissions and the posting switch.
import { useState } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { Calculator, Check, Lock, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tip } from "@/components/ui/overlays";
import { createDraftAction, openSettlementAction } from "./actions";

export function PrepareDraftButton({ merchantId, currency, existingId }: { merchantId: string; currency: "USD" | "LBP"; existingId?: string | null }) {
  const router = useAppRouter();
  const [busy, setBusy] = useState(false);
  if (existingId) {
    return <Button size="sm" variant="secondary" onClick={() => router.push(`/accounting/advances/${existingId}`)}>Open draft</Button>;
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await createDraftAction(merchantId, currency);
          if (!r.ok) return void toast.error(r.error);
          toast.success(`Draft ${r.data.code} prepared — ${r.data.orders} orders`);
          router.push(`/accounting/advances/${r.data.id}`);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Calculator /> Prepare draft
    </Button>
  );
}

export function PrepareSettlementButton({ driverId, currency, existingId }: { driverId: string; currency: "USD" | "LBP"; existingId?: string | null }) {
  const router = useAppRouter();
  const [busy, setBusy] = useState(false);
  if (existingId) {
    return <Button size="sm" variant="secondary" onClick={() => router.push(`/accounting/settlements/${existingId}`)}>Open {currency}</Button>;
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await openSettlementAction(driverId, currency);
          if (!r.ok) return void toast.error(r.error);
          router.push(`/accounting/settlements/${r.data.id}`);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Wallet /> Prepare {currency}
    </Button>
  );
}

/** A posting button that stays visibly locked while posting is switched off. */
export function LockedButton({ label }: { label: string }) {
  return (
    <Tip content="Posting money is switched off until the financial policies (open questions #1–#8 and #20) are confirmed">
      <span>
        <Button disabled variant="secondary"><Lock /> {label}</Button>
      </span>
    </Tip>
  );
}

export function CheckIcon() {
  return <Check className="size-4 text-success" />;
}
