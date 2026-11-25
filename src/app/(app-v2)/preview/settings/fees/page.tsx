// Midnight Logistics preview of /settings/fees: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/settings/fees/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/settings/fees/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("settings.view");
  return <Screen {...props} />;
}
