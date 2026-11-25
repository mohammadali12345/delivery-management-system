// Midnight Logistics preview of /pickup/scan. Same entry rule as the current screen (a pickup
// employee with exactly one open batch goes straight into it), kept inside the preview.
import { redirect } from "next/navigation";
import Screen from "@/app/(app)/pickup/scan/page";
import { requirePermission } from "@/server/auth/guard";
import { listBatches } from "@/server/modules/batches/queries";
export { metadata } from "@/app/(app)/pickup/scan/page";

export default async function Preview() {
  const actor = await requirePermission("pickup.scan");
  if (actor.role === "PICKUP") {
    const open = await listBatches("PICKUP", { status: "OPEN", assigneeId: actor.id });
    if (open.length === 1) redirect(`/preview/pickup/${open[0]!.id}`);
  }
  return <Screen />;
}
