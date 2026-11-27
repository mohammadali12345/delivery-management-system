// Midnight Logistics preview of /driver/orders: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/driver/orders/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/driver/orders/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("driver_app.access");
  return <Screen {...props} />;
}
