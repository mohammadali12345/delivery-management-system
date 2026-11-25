// Midnight Logistics preview of /drivers: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/drivers/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/drivers/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("drivers.view");
  return <Screen {...props} />;
}
