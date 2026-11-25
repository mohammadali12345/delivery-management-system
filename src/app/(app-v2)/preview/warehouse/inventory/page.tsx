// Midnight Logistics preview of /warehouse/inventory: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/warehouse/inventory/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/warehouse/inventory/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("warehouse.view");
  return <Screen {...props} />;
}
