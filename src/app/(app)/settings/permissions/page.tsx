import { Check, Minus } from "lucide-react";
import type { Role } from "@/generated/prisma/enums";
import { PERMISSIONS, ROLE_LABELS, ROLE_PERMISSIONS, type Permission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { Card } from "@/components/ui/primitives";

export const metadata = { title: "Roles & permissions" };

const ROLES = Object.keys(ROLE_LABELS) as Role[];
const GROUPS: { label: string; prefix: string }[] = [
  { label: "Orders", prefix: "orders." },
  { label: "Merchants", prefix: "merchants." },
  { label: "Pickup & warehouse", prefix: "pickup.|warehouse." },
  { label: "Dispatch & delivery", prefix: "dispatch.|drivers.|delivery." },
  { label: "Returns", prefix: "returns." },
  { label: "Finance", prefix: "accounting.|ledger." },
  { label: "Administration", prefix: "dashboard.|reports.|users.|settings.|fees.|audit." },
  { label: "Apps", prefix: "portal.|driver_app." },
];
const label = (p: Permission) => p.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export default async function PermissionsPage() {
  await requirePermission("settings.view");
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted">
        Permissions are defined in code and enforced on the server for every page and action — hiding a button is never the only protection. This view is read-only; per-user overrides are a phase-2 option.
      </p>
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
                          {ROLE_PERMISSIONS[r].includes(p) ? (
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
