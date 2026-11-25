// Midnight Logistics preview of /merchants: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/merchants/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/merchants/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("merchants.view");
  return <Screen {...props} />;
}
