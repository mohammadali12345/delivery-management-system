import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { PageBody, PageHeader } from "@/components/app/page";
import { MerchantForm } from "../merchant-form";

export const metadata = { title: "New merchant" };

export default async function NewMerchantPage() {
  await requirePermission("merchants.manage");
  const zones = await db.zone.findMany({ orderBy: [{ sortOrder: "asc" }], select: { id: true, name: true } });
  return (
    <PageBody className="max-w-3xl">
      <PageHeader title="New merchant" description="Fee rules and the return-fee policy are configured separately once confirmed." />
      <MerchantForm zones={zones} />
    </PageBody>
  );
}
