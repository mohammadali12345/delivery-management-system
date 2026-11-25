// Midnight Logistics preview of /returns/receive/[id]: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/returns/receive/[id]/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/returns/receive/[id]/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("returns.view");
  return <Screen {...props} />;
}
