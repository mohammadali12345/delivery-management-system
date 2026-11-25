// Midnight Logistics preview of /drivers/[id]: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/drivers/[id]/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/drivers/[id]/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("drivers.view");
  return <Screen {...props} />;
}
