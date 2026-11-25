// Midnight Logistics preview of /returns/handover/[id]: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/returns/handover/[id]/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/returns/handover/[id]/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("returns.view");
  return <Screen {...props} />;
}
