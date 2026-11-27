import { Check, Minus } from "lucide-react";
import type { Role } from "@/generated/prisma/enums";
import { LOCKED_PERMISSIONS, PERMISSIONS, ROLE_LABELS, rolePermissions, type Permission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { permissionMatrix } from "@/server/modules/settings/permissions";
import { Card } from "@/components/ui/primitives";
import { RoleEditor } from "./role-editor";

export const metadata = { title: "Roles & permissions" };

const ROLES = Object.keys(ROLE_LABELS) as Role[];
const GROUPS: { label: string; prefix: string }[] = [
  { label: "Orders", prefix: "orders." },
  { label: "Merchants", prefix: "merchants." },
  { label: "Pickup & warehouse", prefix: "pickup.|warehouse." },
  { label: "Dispatch & delivery", prefix: "dispatch.|drivers.|delivery." },
  { label: "Returns", prefix: "returns." },
  { label: "Financial information and actions", prefix: "accounting.|ledger." },
  { label: "Administration", prefix: "dashboard.|reports.|users.|settings.|fees.|audit." },
  { label: "Apps", prefix: "portal.|driver_app." },
];
const label = (p: Permission) => p.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default async function PermissionsPage() {
  const actor = await requirePermission("settings.view");
  const matrix = await permissionMatrix();
  const isSuperAdmin = actor.role === "SUPER_ADMIN";
  const groups = GROUPS.map((g) => ({
    label: g.label,
    help: g.label.startsWith("Financial") ? "Accounting view shows money: merchant balances, driver cash, statements" : undefined,
    permissions: PERMISSIONS.filter((p) => g.prefix.split("|").some((x) => p.startsWith(x))).map((p) => ({ key: p, label: label(p) })),
  }));
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted">
        Every page and action checks these permissions on the server — hiding a button is never the only protection.
        {isSuperAdmin
          ? " As Super Admin you can change the staff roles below. Super Admin, Driver and Merchant are fixed, and which orders a role sees follows the role."
          : " Only a Super Admin can change them."}
      </p>
      {isSuperAdmin && (
        <RoleEditor
          roles={matrix.filter((m) => m.editable).map((m) => ({ role: m.role, label: m.label, permissions: m.permissions, defaults: m.defaults, customized: !!m.customized }))}
          groups={groups}
          locked={[...LOCKED_PERMISSIONS]}
        />
      )}
      <Card className="overflow-hidden">
        <div className="scrollbar-thin overflow-x-auto">
          <table className="w-full min-w-[860px] text-[12.5px]">
            <thead className="sticky top-0 bg-surface-2">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5 text-start font-medium text-muted">Permission</th>
                {ROLES.map((r) => (
                  <th key={r} className="px-2 py-2.5 text-center font-medium text-muted">{ROLE_LABELS[r].replace(" Employee", "").replace("Operations ", "Ops ")}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {GROUPS.map((g) => {
                const perms = PERMISSIONS.filter((p) => g.prefix.split("|").some((x) => p.startsWith(x)));
                return [
                  <tr key={g.label} className="bg-surface-2/60">
                    <td colSpan={ROLES.length + 1} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle">{g.label}</td>
                  </tr>,
                  ...perms.map((p) => (
                    <tr key={p} className="border-t border-border hover:bg-surface-2">
                      <td className="px-4 py-2"><span className="text-fg">{label(p)}</span> <code className="ms-1 font-mono text-[10.5px] text-subtle">{p}</code></td>
                      {ROLES.map((r) => (
                        <td key={r} className="px-2 py-2 text-center">
                          {rolePermissions(r).includes(p) ? (
                            <Check className="mx-auto size-4 text-success" aria-label="Allowed" />
                          ) : (
                            <Minus className="mx-auto size-3.5 text-border-strong" aria-label="Not allowed" />
                          )}
                        </td>
                      ))}
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
