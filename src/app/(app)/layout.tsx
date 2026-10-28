import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasPermission, homeFor, ROLE_LABELS } from "@/domain/permissions";
import { requireActor } from "@/server/auth/guard";
import { getCompany } from "@/server/modules/settings/service";
import { AppShell, SIDEBAR_COOKIE } from "@/components/shell/app-shell";
import { NAV } from "@/components/shell/nav-config";

/** Staff workspace. Drivers and merchants have their own dedicated apps. */
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  if (actor.role === "DRIVER" || actor.role === "MERCHANT") redirect(homeFor(actor.role));

  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => hasPermission(actor.role, i.permission)) })).filter((g) => g.items.length > 0);
  const [company, jar] = await Promise.all([getCompany(), cookies()]);

  return (
    <AppShell
      groups={groups}
      companyName={company.name}
      initialCollapsed={jar.get(SIDEBAR_COOKIE)?.value === "1"}
      searchEnabled={hasPermission(actor.role, "orders.view.all")}
      user={{ name: actor.name, email: actor.email, roleLabel: ROLE_LABELS[actor.role] }}
    >
      {children}
    </AppShell>
  );
}
