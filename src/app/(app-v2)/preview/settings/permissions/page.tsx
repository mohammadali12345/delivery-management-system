// Midnight Logistics preview of /settings/permissions: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/settings/permissions/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/settings/permissions/page";

export default async function Preview() {
  await requirePermission("settings.view");
  return <Screen />;
}
