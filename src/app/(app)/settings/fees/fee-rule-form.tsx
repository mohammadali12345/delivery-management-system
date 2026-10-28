"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, Input, Select } from "@/components/ui/primitives";
import { FormField } from "@/components/app/form";
import { addFeeRuleAction, endFeeRuleAction } from "../actions";

export function FeeRuleForm({ merchants, zones }: { merchants: { id: string; name: string }[]; zones: { id: string; name: string }[] }) {
  const [v, setV] = useState({ scope: "GLOBAL", merchantId: "", zoneId: "", currency: "USD", amount: "" });
  const [pending, start] = useTransition();
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const needsMerchant = v.scope === "MERCHANT" || v.scope === "MERCHANT_ZONE";
  const needsZone = v.scope === "ZONE" || v.scope === "MERCHANT_ZONE";

  return (
    <Card>
      <form
        className="grid items-end gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[150px_1fr_1fr_110px_130px_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addFeeRuleAction({ ...v, merchantId: needsMerchant ? v.merchantId : "", zoneId: needsZone ? v.zoneId : "" });
            if (r.ok) {
              toast.success("Fee rule added", { description: "Takes effect for new orders from now. Existing orders keep their fee." });
              setV((s) => ({ ...s, amount: "" }));
            } else toast.error(r.error);
          });
        }}
      >
        <FormField label="Applies to">
          {(p) => (
            <Select {...p} value={v.scope} onChange={set("scope")}>
              <option value="GLOBAL">Everyone (default)</option>
              <option value="ZONE">An area</option>
              <option value="MERCHANT">A merchant</option>
              <option value="MERCHANT_ZONE">Merchant + area</option>
            </Select>
          )}
        </FormField>
        <FormField label="Merchant">
          {(p) => (
            <Select {...p} value={v.merchantId} onChange={set("merchantId")} disabled={!needsMerchant}>
              <option value="">{needsMerchant ? "Choose…" : "—"}</option>
              {merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label="Area">
          {(p) => (
            <Select {...p} value={v.zoneId} onChange={set("zoneId")} disabled={!needsZone}>
              <option value="">{needsZone ? "Choose…" : "—"}</option>
              {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
            </Select>
          )}
        </FormField>
        <FormField label="Currency">
          {(p) => (
            <Select {...p} value={v.currency} onChange={set("currency")}>
              <option value="USD">USD</option>
              <option value="LBP">LBP</option>
            </Select>
          )}
        </FormField>
        <FormField label="Fee">{(p) => <Input {...p} value={v.amount} onChange={set("amount")} inputMode="decimal" className="tabular text-end" placeholder={v.currency === "USD" ? "5.00" : "0"} />}</FormField>
        <Button type="submit" loading={pending}><Plus /> Add rule</Button>
      </form>
    </Card>
  );
}

export function EndRuleButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      loading={pending}
      onClick={() => {
        if (!confirm("End this rule now? New orders will fall back to the next matching rule.")) return;
        start(async () => {
          const r = await endFeeRuleAction(id);
          if (r.ok) toast.success("Rule ended");
          else toast.error(r.error);
        });
      }}
    >
      End
    </Button>
  );
}
