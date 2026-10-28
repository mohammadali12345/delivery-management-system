import { FileSpreadsheet } from "lucide-react";
import { requirePermission } from "@/server/auth/guard";
import { Card } from "@/components/ui/primitives";
import { EmptyState, PageHeader, PreviewBanner } from "@/components/app/page";

export const metadata = { title: "Statements" };

export default async function PortalStatements() {
  await requirePermission("portal.access");
  return (
    <>
      <PageHeader title="Statements" description="Advances paid, delivery-fee deductions, return adjustments and your balance." />
      <PreviewBanner phase={6}>Statements are generated from the accounting ledger, which starts recording advances in Phase 5.</PreviewBanner>
      <Card><EmptyState icon={FileSpreadsheet} title="No statements yet" description="Your first statement appears after your first advance payment is recorded." /></Card>
    </>
  );
}
