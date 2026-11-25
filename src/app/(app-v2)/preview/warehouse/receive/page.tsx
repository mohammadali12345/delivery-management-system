// Midnight Logistics preview of /warehouse/receive: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/warehouse/receive/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/warehouse/receive/page";

export default async function Preview() {
  await requirePermission("warehouse.scan");
  return <Screen />;
}
