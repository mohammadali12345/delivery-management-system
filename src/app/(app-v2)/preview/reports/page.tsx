// Midnight Logistics preview of /reports: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/reports/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/reports/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("reports.view");
  return <Screen {...props} />;
}
