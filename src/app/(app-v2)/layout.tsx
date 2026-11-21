import { redirect } from "next/navigation";
import { hasPermission, homeFor, ROLE_LABELS } from "@/domain/permissions";
import { requireActor } from "@/server/auth/guard";
import { getCompany } from "@/server/modules/settings/service";
import { NAV } from "@/components/shell/nav-config";
import { V2Shell } from "@/components/v2/shell";

/** v2 design preview of the staff workspace. Same access rules as the (app) layout. */
export default async function PreviewLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor();
  if (actor.role === "DRIVER" || actor.role === "MERCHANT") redirect(homeFor(actor.role));
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => hasPermission(actor.role, i.permission)) })).filter((g) => g.items.length > 0);
  const company = await getCompany();
  return (
    <>
    {/* Waybill tokens on <html> before first paint (no flash of the current design's colours or
        fonts). The shell keeps the class in sync on client-side navigation. */}
    <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('v2')" }} />
    <V2Shell groups={groups} companyName={company.name} searchEnabled={hasPermission(actor.role, "orders.view.all")} user={{ name: actor.name, email: actor.email, roleLabel: ROLE_LABELS[actor.role] }}>
      {children}
    </V2Shell>
    </>
  );
}
