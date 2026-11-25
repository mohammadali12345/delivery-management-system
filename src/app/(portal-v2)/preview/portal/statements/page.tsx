// Midnight Logistics preview of /portal/statements: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/portal/statements/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/portal/statements/page";

export default async function Preview() {
  await requirePermission("portal.access");
  return <Screen />;
}
