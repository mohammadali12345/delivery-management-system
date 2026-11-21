import { Page, PanelSkeleton, Skeleton, StatsSkeleton, TitleSkeleton } from "@/components/v2/ui";

/** Accounting placeholder: posting notice, money positions, chart and work queue. */
export default function Loading() {
  return (
    <Page>
      <span className="sr-only" role="status">Loading accounting</span>
      <TitleSkeleton actions={0} />
      <Skeleton className="mb-5 h-12 w-full rounded-[var(--r-lg)]" />
      <StatsSkeleton count={3} />
      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <PanelSkeleton chart className="xl:col-span-2" />
        <PanelSkeleton rows={5} />
      </div>
    </Page>
  );
}
