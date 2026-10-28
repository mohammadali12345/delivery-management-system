import { requirePermission } from "@/server/auth/guard";
import { PageBody, PageHeader } from "@/components/app/page";
import { SettingsNav } from "./settings-nav";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("settings.view");
  return (
    <PageBody className="max-w-[1100px]">
      <PageHeader title="Settings" description="Company profile, delivery-fee rules and access control." />
      <SettingsNav />
      {children}
    </PageBody>
  );
}
