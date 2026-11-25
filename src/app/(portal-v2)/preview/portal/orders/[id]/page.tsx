// Midnight Logistics preview of /portal/orders/[id]: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/portal/orders/[id]/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/portal/orders/[id]/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("portal.access");
  return <Screen {...props} />;
}
