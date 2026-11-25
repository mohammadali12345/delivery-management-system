// Midnight Logistics preview of /orders/[id]/edit: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/orders/[id]/edit/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/orders/[id]/edit/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("orders.edit");
  return <Screen {...props} />;
}
