// Midnight Logistics preview of /portal: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/portal/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/portal/page";

export default async function Preview() {
  await requirePermission("portal.access");
  return <Screen />;
}
