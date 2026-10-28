"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, Input } from "@/components/ui/primitives";
import { FormField } from "@/components/app/form";
import { saveCompanyAction } from "./actions";

export function CompanyForm({ initial, canEdit }: { initial: { name: string; phone: string; email: string; address: string }; canEdit: boolean }) {
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  return (
    <Card>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await saveCompanyAction(v);
            if (r.ok) toast.success("Company profile saved");
            else toast.error(r.error);
          });
        }}
      >
        <fieldset disabled={!canEdit} className="grid gap-4 p-5 sm:grid-cols-2">
          <FormField label="Company name" required hint="Shown in the sidebar and on documents">{(p) => <Input {...p} value={v.name} onChange={set("name")} />}</FormField>
          <FormField label="Phone">{(p) => <Input {...p} value={v.phone} onChange={set("phone")} />}</FormField>
          <FormField label="Email">{(p) => <Input {...p} type="email" value={v.email} onChange={set("email")} />}</FormField>
          <FormField label="Address">{(p) => <Input {...p} value={v.address} onChange={set("address")} />}</FormField>
        </fieldset>
        <div className="flex items-center justify-between border-t border-border bg-surface-2/60 px-5 py-3.5">
          <span className="text-[12px] text-muted">{canEdit ? (dirty ? "Unsaved changes" : "") : "Only a Super Admin can change company settings"}</span>
          <Button type="submit" loading={pending} disabled={!canEdit || !dirty}>Save</Button>
        </div>
      </form>
    </Card>
  );
}
