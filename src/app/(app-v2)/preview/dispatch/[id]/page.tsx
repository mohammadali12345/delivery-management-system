// Midnight Logistics preview of /dispatch/[id]: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/dispatch/[id]/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/dispatch/[id]/page";

export default async function Preview(props: React.ComponentProps<typeof Screen>) {
  await requirePermission("dispatch.view");
  return <Screen {...props} />;
}
