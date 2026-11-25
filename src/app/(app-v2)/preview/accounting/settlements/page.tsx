// Midnight Logistics preview of /accounting/settlements: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/accounting/settlements/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/accounting/settlements/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("accounting.view");
  return <Screen {...props} />;
}
