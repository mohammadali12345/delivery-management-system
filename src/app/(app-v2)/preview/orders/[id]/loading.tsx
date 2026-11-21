import { Page, PanelSkeleton, Skeleton } from "@/components/v2/ui";

/** Shipment placeholder: label, journey, details and side column. */
export default function Loading() {
  return (
    <Page>
      <span className="sr-only" role="status">Loading the shipment</span>
      <Skeleton className="mb-4 h-3 w-20" />
      <div className="mb-6 flex flex-wrap items-center gap-2.5">
        <Skeleton className="h-9 w-40 rounded-[var(--r-xs)]" />
        <Skeleton className="h-[22px] w-28 rounded-[var(--r-xs)]" />
      </div>
      <Skeleton className="-mt-3 mb-6 h-7 w-56" />
      <div className="wb-card wb-raised p-5">
        <Skeleton className="h-5 w-48" />
        <div className="mt-6 grid grid-cols-5 gap-4">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
      </div>
      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2"><PanelSkeleton rows={4} /><PanelSkeleton rows={3} /></div>
        <div className="space-y-5"><PanelSkeleton rows={3} /><PanelSkeleton rows={5} /></div>
      </div>
    </Page>
  );
}
