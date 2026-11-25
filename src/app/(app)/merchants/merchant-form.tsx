"use client";

import { useAppRouter } from "@/components/shell/use-app-router";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, Input, Select, Textarea } from "@/components/ui/primitives";
import { FormField } from "@/components/app/form";
import type { MerchantErrors } from "@/server/modules/merchants/service";
import { saveMerchantAction } from "./actions";

type Values = {
  code: string; name: string; contactName: string; phone: string; email: string; address: string;
  zoneId: string; defaultCurrency: "USD" | "LBP"; status: "ACTIVE" | "PAUSED" | "ARCHIVED"; notes: string;
};

export function MerchantForm({ initial, id, zones }: { initial?: Partial<Values>; id?: string; zones: { id: string; name: string }[] }) {
  const router = useAppRouter();
  const [v, setV] = useState<Values>({
    code: "", name: "", contactName: "", phone: "", email: "", address: "", zoneId: "", defaultCurrency: "USD", status: "ACTIVE", notes: "", ...initial,
  });
  const [errors, setErrors] = useState<MerchantErrors>({});
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(v) !== JSON.stringify({ code: "", name: "", contactName: "", phone: "", email: "", address: "", zoneId: "", defaultCurrency: "USD", status: "ACTIVE", notes: "", ...initial });

  const set = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setV((s) => ({ ...s, [k]: e.target.value }));
    setErrors((er) => ({ ...er, [k]: undefined }));
  };

  return (
    <Card>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await saveMerchantAction(v, id);
            if (!r.ok) {
              setErrors(r.errors);
              toast.error("Merchant not saved", { description: Object.values(r.errors)[0] });
              return;
            }
            toast.success(id ? "Merchant updated" : "Merchant created");
            router.push(`/merchants/${r.data.id}`);
          });
        }}
      >
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <FormField label="Business name" required error={errors.name}>{(p) => <Input {...p} value={v.name} onChange={set("name")} autoFocus />}</FormField>
          <FormField label="Short code" required error={errors.code} hint="Used on barcodes and reports, e.g. CGC">
            {(p) => <Input {...p} value={v.code} onChange={set("code")} className="font-mono uppercase" maxLength={6} />}
          </FormField>
          <FormField label="Contact person" error={errors.contactName}>{(p) => <Input {...p} value={v.contactName} onChange={set("contactName")} />}</FormField>
          <FormField label="Phone" required error={errors.phone}>{(p) => <Input {...p} value={v.phone} onChange={set("phone")} inputMode="tel" />}</FormField>
          <FormField label="Email" error={errors.email}>{(p) => <Input {...p} type="email" value={v.email} onChange={set("email")} />}</FormField>
          <FormField label="Area" error={errors.zoneId}>
            {(p) => (
              <Select {...p} value={v.zoneId} onChange={set("zoneId")}>
                <option value="">—</option>
                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
              </Select>
            )}
          </FormField>
          <FormField label="Pickup address" error={errors.address} className="sm:col-span-2">{(p) => <Input {...p} value={v.address} onChange={set("address")} />}</FormField>
          <FormField label="Default currency" required>
            {(p) => (
              <Select {...p} value={v.defaultCurrency} onChange={set("defaultCurrency")}>
                <option value="USD">USD</option>
                <option value="LBP">LBP</option>
              </Select>
            )}
          </FormField>
          <FormField label="Status" required>
            {(p) => (
              <Select {...p} value={v.status} onChange={set("status")}>
                <option value="ACTIVE">Active</option>
                <option value="PAUSED">Paused — no new orders</option>
                <option value="ARCHIVED">Archived</option>
              </Select>
            )}
          </FormField>
          <FormField label="Internal notes" className="sm:col-span-2">{(p) => <Textarea {...p} value={v.notes} onChange={set("notes")} />}</FormField>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border bg-surface-2/60 px-5 py-3.5">
          <span className="text-[12px] text-muted">{dirty ? "Unsaved changes" : ""}</span>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (!dirty || confirm("Discard unsaved changes?")) router.back();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" loading={pending}>{id ? "Save changes" : "Create merchant"}</Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
