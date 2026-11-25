// Midnight Logistics preview of /accounting/settlements/[id]: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/accounting/settlements/[id]/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/accounting/settlements/[id]/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("accounting.view");
  return <Screen {...props} />;
}
