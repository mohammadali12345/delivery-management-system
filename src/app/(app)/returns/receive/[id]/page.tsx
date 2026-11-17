import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/guard";
import { getBatch } from "@/server/modules/batches/queries";
import { BatchPage } from "@/components/app/batch-page";

export const metadata = { title: "Return check-in" };

export default async function ReturnCheckInPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("returns.view");
  const { id } = await params;
  const batch = await getBatch(id);
  if (!batch || batch.type !== "RETURN_RECEIPT") notFound();
  return <BatchPage actor={actor} batch={batch} />;
}
