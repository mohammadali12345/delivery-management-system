import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { PageBody, PageHeader } from "@/components/app/page";
import { MerchantForm } from "../../merchant-form";

export const metadata = { title: "Edit merchant" };

export default async function EditMerchantPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("merchants.manage");
  const { id } = await params;
  const [m, zones] = await Promise.all([
    db.merchant.findUnique({ where: { id } }),
    db.zone.findMany({ orderBy: [{ sortOrder: "asc" }], select: { id: true, name: true } }),
  ]);
  if (!m) notFound();
  return (
    <PageBody className="max-w-3xl">
      <PageHeader title={`Edit ${m.name}`} />
      <MerchantForm
        id={m.id}
        zones={zones}
        initial={{
          code: m.code, name: m.name, contactName: m.contactName ?? "", phone: m.phone, email: m.email ?? "", address: m.address ?? "",
          zoneId: m.zoneId ?? "", defaultCurrency: m.defaultCurrency, status: m.status, notes: m.notes ?? "",
        }}
      />
    </PageBody>
  );
}
