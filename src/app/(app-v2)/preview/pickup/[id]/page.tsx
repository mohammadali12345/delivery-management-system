// Midnight Logistics preview of /pickup/[id]: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/pickup/[id]/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/pickup/[id]/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("pickup.view");
  return <Screen {...props} />;
}
