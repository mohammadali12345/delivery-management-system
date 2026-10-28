"use client";

import { useActionState, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, ArrowRight, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/primitives";
import { login, type LoginState } from "../actions";

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const [show, setShow] = useState(false);

  return (
    <form action={action} className="mt-8 space-y-4" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="username" autoFocus required defaultValue={state.email} placeholder="name@company.com" className="h-10" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <div className="relative">
          <Input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required className="h-10 pe-10" />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute end-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-subtle transition-colors hover:text-fg"
            aria-label={show ? "Hide password" : "Show password"}
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
      </div>
      <AnimatePresence>
        {state.error && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            role="alert"
            className="overflow-hidden"
          >
            <div className="flex items-center gap-2 rounded-md border border-danger/25 bg-danger-soft px-3 py-2 text-[13px] text-danger-fg">
              <AlertCircle className="size-4 shrink-0" />
              {state.error}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <Button type="submit" size="lg" className="group w-full" loading={pending}>
        Sign in
        {!pending && <ArrowRight className="transition-transform group-hover:translate-x-0.5 rtl-flip" />}
      </Button>
    </form>
  );
}
