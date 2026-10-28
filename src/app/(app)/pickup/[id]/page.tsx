import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/guard";
import { getBatch } from "@/server/modules/batches/queries";
import { BatchPage } from "@/components/app/batch-page";

export const metadata = { title: "Pickup batch" };

export default async function PickupBatchPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("pickup.view");
  const { id } = await params;
  const batch = await getBatch(id);
  if (!batch || batch.type !== "PICKUP" || (actor.role === "PICKUP" && batch.assigneeId !== actor.id)) notFound();
  return <BatchPage actor={actor} batch={batch} />;
}
