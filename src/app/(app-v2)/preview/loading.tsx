import { Page, PanelSkeleton, StatsSkeleton, TitleSkeleton } from "@/components/v2/ui";

/** Dashboard placeholder in the shape of the page: route, figures, main chart. */
export default function Loading() {
  return (
    <Page>
      <span className="sr-only" role="status">Loading the dashboard</span>
      <TitleSkeleton actions={3} />
      <PanelSkeleton rows={3} className="wb-raised" />
      <div className="mt-5"><StatsSkeleton /></div>
      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <PanelSkeleton chart className="xl:col-span-2" />
        <PanelSkeleton rows={7} />
      </div>
    </Page>
  );
}
