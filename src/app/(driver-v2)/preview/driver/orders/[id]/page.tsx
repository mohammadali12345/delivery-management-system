// Midnight Logistics preview of /driver/orders/[id]: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/driver/orders/[id]/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/driver/orders/[id]/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("driver_app.access");
  return <Screen {...props} />;
}
