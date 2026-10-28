import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/guard";
import { getBatch } from "@/server/modules/batches/queries";
import { BatchPage } from "@/components/app/batch-page";

export const metadata = { title: "Warehouse receipt" };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("warehouse.view");
  const { id } = await params;
  const batch = await getBatch(id);
  if (!batch || batch.type !== "WAREHOUSE_RECEIPT") notFound();
  return <BatchPage actor={actor} batch={batch} />;
}
