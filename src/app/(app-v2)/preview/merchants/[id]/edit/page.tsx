// Midnight Logistics preview of /merchants/[id]/edit: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/merchants/[id]/edit/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/merchants/[id]/edit/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("merchants.manage");
  return <Screen {...props} />;
}
