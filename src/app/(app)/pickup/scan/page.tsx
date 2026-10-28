import { requirePermission } from "@/server/auth/guard";
import { PageBody, PageHeader, PreviewBanner } from "@/components/app/page";
import { ScanStation } from "@/components/app/scan-station";

export const metadata = { title: "Pickup scanner" };

export default async function PickupScanPage() {
  await requirePermission("pickup.scan");
  return (
    <PageBody className="max-w-[1200px]">
      <PageHeader title="Pickup scanner" description="Works with USB and Bluetooth barcode guns (keyboard mode). Keep this field focused and scan." />
      <PreviewBanner phase={3}>Scans look up the real order so you can test your scanner hardware, but nothing is recorded and custody does not change yet.</PreviewBanner>
      <ScanStation title="Scan invoice barcodes at the merchant" />
    </PageBody>
  );
}
