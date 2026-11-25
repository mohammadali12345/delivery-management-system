// Midnight Logistics preview of /merchants/new: the current screen, unchanged, inside the Waybill shell.
import Screen from "@/app/(app)/merchants/new/page";
import { requirePermission } from "@/server/auth/guard";
export { metadata } from "@/app/(app)/merchants/new/page";

export default async function Preview() {
  await requirePermission("merchants.manage");
  return <Screen />;
}
