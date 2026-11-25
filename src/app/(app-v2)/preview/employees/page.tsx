// Midnight Logistics preview of /employees: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/employees/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/employees/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("users.view");
  return <Screen {...props} />;
}
