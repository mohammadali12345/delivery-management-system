"use client";
// Super Admin editor for one staff role at a time. The server re-checks everything:
// only a Super Admin may save, only staff roles are editable, locked permissions keep
// their default.
import { useMemo, useState } from "react";
import { Lock, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { useAppRouter } from "@/components/shell/use-app-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { resetRolePermissionsAction, updateRolePermissionsAction } from "../actions";

export type EditorRole = { role: string; label: string; permissions: string[]; defaults: string[]; customized: boolean };
export type EditorGroup = { label: string; help?: string; permissions: { key: string; label: string }[] };

export function RoleEditor({ roles, groups, locked }: { roles: EditorRole[]; groups: EditorGroup[]; locked: string[] }) {
  const router = useAppRouter();
  const [roleKey, setRoleKey] = useState(roles[0]!.role);
  const role = roles.find((r) => r.role === roleKey)!;
  const [draft, setDraft] = useState<Record<string, Set<string>>>(() => Object.fromEntries(roles.map((r) => [r.role, new Set(r.permissions)])));
  const [busy, setBusy] = useState(false);
  const current = draft[roleKey]!;
  const dirty = useMemo(() => current.size !== role.permissions.length || role.permissions.some((p) => !current.has(p)), [current, role]);

  const toggle = (p: string) =>
    setDraft((d) => {
      const next = new Set(d[roleKey]);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return { ...d, [roleKey]: next };
    });

  async function save() {
    setBusy(true);
    try {
      const r = await updateRolePermissionsAction(roleKey, [...current]);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${role.label} permissions saved`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  async function reset() {
    setBusy(true);
    try {
      const r = await resetRolePermissionsAction(roleKey);
      if (!r.ok) return void toast.error(r.error);
      setDraft((d) => ({ ...d, [roleKey]: new Set(role.defaults) }));
      toast.success(`${role.label} is back to the default permissions`);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-[14px] font-semibold">Edit a role</h2>
          <p className="text-[12.5px] text-muted">Changes apply to everyone with that role at their next page load. Every change is recorded in the audit log</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={reset} disabled={busy || !role.customized}><RotateCcw /> Reset to defaults</Button>
          <Button onClick={save} loading={busy} disabled={!dirty}>{!busy && <Save />} Save {role.label}</Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-border px-3 py-2" role="tablist" aria-label="Role">
        {roles.map((r) => (
          <button
            key={r.role}
            type="button"
            role="tab"
            aria-selected={r.role === roleKey}
            onClick={() => setRoleKey(r.role)}
            className={cn("rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors", r.role === roleKey ? "bg-surface-3 text-fg" : "text-muted hover:text-fg")}
          >
            {r.label}
            {r.customized && <span className="ms-1.5 text-[11.5px] text-warning-fg">customised</span>}
          </button>
        ))}
      </div>
      <div className="grid gap-x-6 gap-y-4 p-4 sm:grid-cols-2">
        {groups.map((g) => (
          <fieldset key={g.label}>
            <legend className="text-[12.5px] font-medium text-muted">{g.label}</legend>
            {g.help && <p className="text-[12px] text-subtle">{g.help}</p>}
            <ul className="mt-1.5 space-y-1">
              {g.permissions.map((p) => {
                const isLocked = locked.includes(p.key);
                const on = current.has(p.key);
                const changed = on !== role.defaults.includes(p.key);
                return (
                  <li key={p.key}>
                    <label className={cn("flex items-center gap-2 rounded-md px-2 py-1 text-[13px]", isLocked ? "text-subtle" : "cursor-pointer hover:bg-surface-2")}>
                      <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={on} disabled={isLocked || busy} onChange={() => toggle(p.key)} />
                      <span>{p.label}</span>
                      <code className="font-mono text-[11px] text-subtle">{p.key}</code>
                      {isLocked && <Lock className="size-3.5" aria-label="Follows the role, not editable" />}
                      {changed && !isLocked && <span className="ms-auto text-[11.5px] text-warning-fg">{on ? "added" : "removed"}</span>}
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        ))}
      </div>
    </section>
  );
}
