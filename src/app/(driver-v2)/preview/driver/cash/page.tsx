// Midnight Logistics preview of /driver/cash: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/driver/cash/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/driver/cash/page";

export default async function Preview() {
  await requirePermission("driver_app.access");
  return <Screen />;
}
