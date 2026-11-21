import { Page, PanelSkeleton, StatsSkeleton, TitleSkeleton } from "@/components/v2/ui";

/** Warehouse placeholder: figures, incoming batches, recent receipts. */
export default function Loading() {
  return (
    <Page>
      <span className="sr-only" role="status">Loading the warehouse</span>
      <TitleSkeleton actions={2} />
      <StatsSkeleton count={6} />
      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2"><PanelSkeleton rows={5} /><PanelSkeleton rows={6} /></div>
        <PanelSkeleton rows={3} />
      </div>
    </Page>
  );
}
