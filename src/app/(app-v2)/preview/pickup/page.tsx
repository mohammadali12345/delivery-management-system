// Midnight Logistics preview of /pickup: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/pickup/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/pickup/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("pickup.view");
  return <Screen {...props} />;
}
