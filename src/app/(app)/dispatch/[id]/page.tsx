import { notFound } from "next/navigation";
import { requirePermission } from "@/server/auth/guard";
import { getBatch } from "@/server/modules/batches/queries";
import { BatchPage } from "@/components/app/batch-page";

export const metadata = { title: "Dispatch run" };

export default async function DispatchRunPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePermission("dispatch.view");
  const { id } = await params;
  const batch = await getBatch(id);
  if (!batch || batch.type !== "DISPATCH") notFound();
  return <BatchPage actor={actor} batch={batch} />;
}
