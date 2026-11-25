// Midnight Logistics preview of /driver: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/driver/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/driver/page";

export default async function Preview() {
  await requirePermission("driver_app.access");
  return <Screen />;
}
