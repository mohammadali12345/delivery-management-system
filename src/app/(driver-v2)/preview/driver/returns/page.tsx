// Midnight Logistics preview of /driver/returns: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/driver/returns/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/driver/returns/page";

export default async function Preview() {
  await requirePermission("driver_app.access");
  return <Screen />;
}
