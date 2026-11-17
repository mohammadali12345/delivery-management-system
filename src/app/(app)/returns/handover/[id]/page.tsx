import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/guard";
import { getBatch } from "@/server/modules/batches/queries";
import { BatchPage } from "@/components/app/batch-page";

export const metadata = { title: "Merchant handover" };

export default async function MerchantHandoverPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("returns.view");
  const { id } = await params;
  const batch = await getBatch(id);
  // Pickup employees only see handovers assigned to them.
  if (!batch || batch.type !== "MERCHANT_RETURN" || (actor.role === "PICKUP" && batch.assigneeId !== actor.id)) notFound();
  return <BatchPage actor={actor} batch={batch} />;
}
