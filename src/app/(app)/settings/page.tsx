import { Globe, Languages } from "lucide-react";
import { hasPermission } from "@/domain/permissions";
import { requirePermission } from "@/server/auth/guard";
import { getCompany } from "@/server/modules/settings/service";
import { Card, CardHeader } from "@/components/ui/primitives";
import { DecisionPendingBadge } from "@/components/app/page";
import { CompanyForm } from "./company-form";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const actor = await requirePermission("settings.view");
  const company = await getCompany();
  return (
    <div className="space-y-4">
      <CompanyForm initial={company} canEdit={hasPermission(actor.role, "settings.manage")} />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader title={<span className="inline-flex items-center gap-2"><Languages className="size-4 text-muted" /> Language</span>} action={<DecisionPendingBadge question={15} />} />
          <p className="px-4 py-3 text-[12.5px] text-muted">The interface is built RTL-ready (logical spacing, mirrored icons). Arabic translations are planned per OPEN_QUESTIONS #15.</p>
        </Card>
        <Card>
          <CardHeader title={<span className="inline-flex items-center gap-2"><Globe className="size-4 text-muted" /> Exchange rate</span>} action={<DecisionPendingBadge question={4} />} />
          <p className="px-4 py-3 text-[12.5px] text-muted">Daily USD/LBP rate entry waits for the FX policy (OPEN_QUESTIONS #4). USD and LBP are never combined without a recorded rate.</p>
        </Card>
      </div>
    </div>
  );
}
