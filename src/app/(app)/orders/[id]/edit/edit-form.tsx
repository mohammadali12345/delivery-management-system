"use client";

import { useState, useTransition } from "react";
import { useAppRouter } from "@/components/shell/use-app-router";
import { Lock, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Input, Kbd, Select, Textarea } from "@/components/ui/primitives";
import { SearchSelect } from "@/components/ui/search-select";
import { FormField } from "@/components/app/form";
import type { EditErrors, editPolicy } from "@/server/modules/orders/edit";
import { editOrderAction } from "../../actions";

type Values = Record<string, string>;
type Policy = ReturnType<typeof editPolicy>;

export function EditOrderForm({
  orderId,
  initial,
  policy,
  merchants,
  zones,
}: {
  orderId: string;
  initial: Values;
  policy: Policy;
  merchants: { id: string; name: string; code: string }[];
  zones: { id: string; name: string; region: string }[];
}) {
  const router = useAppRouter();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<EditErrors>({});
  const [pending, start] = useTransition();
  const field = (k: string) => ({ value: v[k] ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setV((p) => ({ ...p, [k]: e.target.value })) });
  const amountsChanged = v.codAmount !== initial.codAmount || (v.feeOverride ?? "") !== "";

  function submit() {
    start(async () => {
      const r = await editOrderAction(orderId, v);
      if (!r.ok) {
        setErrors(r.errors);
        if (r.errors.form) toast.error(r.errors.form);
        return;
      }
      toast.success(r.changed.length ? `Saved: ${r.changed.join(", ")}` : "Nothing changed");
      router.push(`/orders/${orderId}`);
      router.refresh();
    });
  }

  const locked = (on: boolean) => (on ? undefined : <span className="inline-flex items-center gap-1 text-subtle"><Lock className="size-3" /> Locked after pickup</span>);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          submit();
        }
      }}
      className="space-y-4"
    >
      {errors.form && <div className="rounded-md border border-danger/40 bg-danger-soft px-4 py-2.5 text-[13px] text-danger-fg">{errors.form}</div>}
      <Card>
        <CardHeader title="Package" description={policy.core ? "Editable until the package is collected." : "Collected — merchant, barcode and currency are locked."} />
        <div className="grid gap-4 p-4 md:grid-cols-3">
          <FormField label="Merchant" error={errors.merchantId} hint={locked(policy.core)}>
            {(p) =>
              policy.core ? (
                <SearchSelect {...p} id={p.id} value={v.merchantId!} onChange={(x) => setV((s) => ({ ...s, merchantId: x }))} options={merchants.map((m) => ({ value: m.id, label: m.name, hint: m.code }))} />
              ) : (
                <Input {...p} disabled value={merchants.find((m) => m.id === v.merchantId)?.name ?? ""} readOnly />
              )
            }
          </FormField>
          <FormField label="Barcode" error={errors.barcode} hint={locked(policy.core)}>
            {(p) => <Input {...p} {...field("barcode")} disabled={!policy.core} className="font-mono" />}
          </FormField>
          <FormField label="Merchant reference" error={errors.externalRef}>
            {(p) => <Input {...p} {...field("externalRef")} />}
          </FormField>
        </div>
      </Card>

      <Card>
        <CardHeader title="Recipient & delivery" />
        <div className="grid gap-4 p-4 md:grid-cols-2">
          <FormField label="Recipient name" required error={errors.customerName}>{(p) => <Input {...p} {...field("customerName")} />}</FormField>
          <FormField label="Area" required error={errors.zoneId} hint={policy.core ? "Changing the area re-calculates the fee" : "Fee stays as snapshotted"}>
            {(p) => <SearchSelect {...p} id={p.id} value={v.zoneId!} onChange={(x) => setV((s) => ({ ...s, zoneId: x }))} options={zones.map((z) => ({ value: z.id, label: z.name, hint: z.region }))} />}
          </FormField>
          <FormField label="Phone" required error={errors.phone}>{(p) => <Input {...p} {...field("phone")} inputMode="tel" />}</FormField>
          <FormField label="Secondary phone" error={errors.phoneAlt}>{(p) => <Input {...p} {...field("phoneAlt")} inputMode="tel" />}</FormField>
          <FormField label="Address" required error={errors.address} className="md:col-span-2">{(p) => <Input {...p} {...field("address")} />}</FormField>
          <FormField label="City / village" error={errors.city}>{(p) => <Input {...p} {...field("city")} />}</FormField>
          <FormField label="Notes" error={errors.notes}>{(p) => <Input {...p} {...field("notes")} />}</FormField>
        </div>
      </Card>

      <Card>
        <CardHeader title="Amounts" description={policy.lockedReason ?? (policy.amountsNeedReason ? "Changing amounts after collection requires a reason and is audited." : undefined)} />
        <div className="grid gap-4 p-4 md:grid-cols-3">
          <FormField label="COD amount" required error={errors.codAmount}>
            {(p) => <Input {...p} {...field("codAmount")} disabled={!policy.amounts} inputMode="decimal" className="tabular" />}
          </FormField>
          <FormField label="Currency" hint={locked(policy.core)}>
            {(p) => (
              <Select {...p} {...field("currency")} disabled={!policy.core}>
                <option value="USD">USD</option>
                <option value="LBP">LBP</option>
              </Select>
            )}
          </FormField>
          <FormField label="Fee override" error={errors.feeOverride} hint={policy.feeOverride ? `Current fee ${initial.currentFee}. Leave empty to keep it.` : "Requires fee permission"}>
            {(p) => <Input {...p} {...field("feeOverride")} disabled={!policy.feeOverride} inputMode="decimal" className="tabular" />}
          </FormField>
          {policy.amountsNeedReason && policy.amounts && amountsChanged && (
            <FormField label="Reason for the amount change" required error={errors.reason} className="md:col-span-3">
              {(p) => <Textarea {...p} {...field("reason")} placeholder="e.g. Merchant corrected the invoice total" />}
            </FormField>
          )}
        </div>
      </Card>

      <div className="flex items-center justify-end gap-3">
        <span className="hidden text-[12px] text-muted sm:inline">
          <Kbd>Ctrl</Kbd> + <Kbd>Enter</Kbd> to save
        </span>
        <Button type="button" variant="secondary" onClick={() => router.back()}>Cancel</Button>
        <Button type="submit" loading={pending}>{!pending && <Save />} Save changes</Button>
      </div>
    </form>
  );
}
