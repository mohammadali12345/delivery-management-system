// Midnight Logistics preview of /orders/import: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/orders/import/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/orders/import/page";

export default async function Preview() {
  await requirePermission("orders.create");
  return <Screen />;
}
