"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/primitives";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/overlays";
import { FormField } from "@/components/app/form";
import { createUserAction, setUserActiveAction } from "./actions";

const ROLES: [string, string][] = [
  ["OPS_MANAGER", "Operations Manager"], ["DATA_ENTRY", "Data Entry"], ["PICKUP", "Pickup Employee"], ["WAREHOUSE", "Warehouse Employee"],
  ["DRIVER", "Driver"], ["ACCOUNTANT", "Accountant"], ["MERCHANT", "Merchant"], ["SUPER_ADMIN", "Super Admin"],
];

export function CreateUserDialog({ merchants, canCreateSuperAdmin }: { merchants: { id: string; name: string }[]; canCreateSuperAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ name: "", email: "", phone: "", role: "DATA_ENTRY", merchantId: "", password: "" });
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((s) => ({ ...s, [k]: e.target.value }));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><UserPlus /> Add user</Button>
      </DialogTrigger>
      <DialogContent title="Add user" description="The user signs in with this email and the temporary password you set. Share it privately.">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await createUserAction(v);
              if (!r.ok) return setError(r.error);
              toast.success(`${v.name} added`);
              setOpen(false);
              setV({ name: "", email: "", phone: "", role: "DATA_ENTRY", merchantId: "", password: "" });
              setError(undefined);
            });
          }}
        >
          <FormField label="Full name" required>{(p) => <Input {...p} value={v.name} onChange={set("name")} autoFocus />}</FormField>
          <FormField label="Email" required>{(p) => <Input {...p} type="email" value={v.email} onChange={set("email")} autoComplete="off" />}</FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Role" required>
              {(p) => (
                <Select {...p} value={v.role} onChange={set("role")}>
                  {ROLES.filter(([r]) => r !== "SUPER_ADMIN" || canCreateSuperAdmin).map(([r, l]) => <option key={r} value={r}>{l}</option>)}
                </Select>
              )}
            </FormField>
            <FormField label="Phone">{(p) => <Input {...p} value={v.phone} onChange={set("phone")} inputMode="tel" />}</FormField>
          </div>
          {v.role === "MERCHANT" && (
            <FormField label="Merchant" required>
              {(p) => (
                <Select {...p} value={v.merchantId} onChange={set("merchantId")}>
                  <option value="">Choose…</option>
                  {merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </Select>
              )}
            </FormField>
          )}
          <FormField label="Temporary password" required hint="At least 10 characters">{(p) => <Input {...p} type="password" value={v.password} onChange={set("password")} autoComplete="new-password" />}</FormField>
          {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-[12.5px] text-danger-fg">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={pending}>Create user</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ToggleActiveButton({ userId, isActive, name }: { userId: string; isActive: boolean; name: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      loading={pending}
      onClick={() => {
        if (isActive && !confirm(`Deactivate ${name}? They will be signed out immediately.`)) return;
        start(async () => {
          const r = await setUserActiveAction(userId, !isActive);
          if (r.ok) toast.success(isActive ? `${name} deactivated` : `${name} reactivated`);
          else toast.error(r.error);
        });
      }}
    >
      {isActive ? "Deactivate" : "Reactivate"}
    </Button>
  );
}
