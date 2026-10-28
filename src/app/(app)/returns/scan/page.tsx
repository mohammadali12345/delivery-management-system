import { requirePermission } from "@/server/auth/guard";
import { db } from "@/server/db";
import { PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { ScanStation } from "@/components/app/scan-station";

export const metadata = { title: "Return scanner" };

export default async function ReturnScanPage() {
  await requirePermission("returns.scan");
  const [withDrivers, ready] = await Promise.all([
    db.order.count({ where: { status: "CANCELLED", custody: "WITH_DRIVER" } }),
    db.order.count({ where: { status: "CANCELLED", returnStage: "READY_FOR_MERCHANT" } }),
  ]);
  return (
    <PageBody className="max-w-[1200px]">
      <PageHeader title="Return scanner" description="Scan cancelled packages as drivers bring them back, and again when handing them to the merchant." />
      <PreviewBanner phase={5}>Lookup only — a cancelled package will only be marked physically returned after a recorded return scan.</PreviewBanner>
      <ScanStation title="Scan returned packages" expected={[{ label: "Expected back from drivers", value: withDrivers }, { label: "Ready for merchant handover", value: ready }]} />
    </PageBody>
  );
}
