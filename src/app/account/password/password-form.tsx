"use client";

import { useState, useTransition } from "react";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/primitives";
import { FormField } from "@/components/app/form";
import { changePasswordAction } from "./actions";

const FIELDS = ["current", "next", "confirm"] as const;

export function ChangePasswordForm({ home, temporary }: { home: string; temporary: boolean }) {
  const [v, setV] = useState({ current: "", next: "", confirm: "" });
  const [error, setError] = useState<{ field?: string; message: string }>();
  const [show, setShow] = useState(false);
  const [pending, start] = useTransition();
  const label = { current: temporary ? "Temporary password" : "Current password", next: "New password", confirm: "Repeat new password" };

  return (
    <form
      className="mt-6 space-y-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await changePasswordAction(v);
          if (!r.ok) return setError({ field: r.field, message: r.error });
          toast.success("Password changed");
          // Full load: nothing rendered before the change is reused.
          window.location.assign(home);
        });
      }}
    >
      {FIELDS.map((k) => (
        <FormField key={k} label={label[k]} required hint={k === "next" ? "At least 10 characters" : undefined} error={error?.field === k ? error.message : undefined}>
          {(p) => (
            <Input
              {...p}
              name={k}
              type={show ? "text" : "password"}
              autoComplete={k === "current" ? "current-password" : "new-password"}
              value={v[k]}
              onChange={(e) => { setV((s) => ({ ...s, [k]: e.target.value })); setError(undefined); }}
              autoFocus={k === "current"}
              className="h-11"
            />
          )}
        </FormField>
      ))}
      <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} className="inline-flex min-h-8 items-center gap-1.5 text-[12.5px] text-muted hover:text-fg">
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />} {show ? "Hide passwords" : "Show passwords"}
      </button>
      {error && !error.field && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[12.5px] text-danger-fg">{error.message}</p>}
      <Button type="submit" size="lg" className="w-full" loading={pending}>Save new password</Button>
    </form>
  );
}
