// Midnight Logistics preview of /returns: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/returns/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/returns/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("returns.view");
  return <Screen {...props} />;
}
