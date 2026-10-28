import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { addDays } from "@/lib/utils";
import { PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { ScanStation } from "@/components/app/scan-station";

export const metadata = { title: "Warehouse receiving" };

export default async function ReceivePage() {
  await requirePermission("warehouse.scan");
  const [inbound, today] = await Promise.all([
    db.order.count({ where: { custody: "WITH_PICKUP_AGENT" } }),
    db.order.count({ where: { receivedAt: { gte: addDays(new Date(), -1) } } }),
  ]);
  return (
    <PageBody className="max-w-[1200px]">
      <PageHeader title="Warehouse receiving" description="Scan every package handed over by pickup employees. This is a separate verification step from pickup." />
      <PreviewBanner phase={3}>
        Lookup only: the scan resolves the real order but does not mark it received. Only a recorded warehouse receipt will make an order eligible for merchant advance.
      </PreviewBanner>
      <ScanStation
        title="Scan received packages"
        expected={[
          { label: "Inbound (with pickup employees)", value: inbound },
          { label: "Received in last 24h", value: today },
        ]}
      />
    </PageBody>
  );
}
