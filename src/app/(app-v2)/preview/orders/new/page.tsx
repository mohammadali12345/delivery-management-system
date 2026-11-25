// Midnight Logistics preview of /orders/new: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/orders/new/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/orders/new/page";

export default async function Preview() {
  await requirePermission("orders.create");
  return <Screen />;
}
