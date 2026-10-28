import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { PageBody, PageHeader } from "@/components/app/page";
import { ImportWizard } from "./import-wizard";

export const metadata = { title: "Import orders" };

export default async function ImportPage() {
  await requirePermission("orders.create");
  const merchants = await db.merchant.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } });
  return (
    <PageBody className="max-w-[1200px]">
      <PageHeader
        title="Import orders"
        description="Register many orders at once from a merchant's spreadsheet. Columns are recognised by name (e.g. Barcode, Name, Phone, Address, Area, COD, Currency)."
      />
      <ImportWizard merchants={merchants} />
    </PageBody>
  );
}
