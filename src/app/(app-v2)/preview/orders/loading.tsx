import { Page, Skeleton, TableSkeleton, TitleSkeleton } from "@/components/v2/ui";

/** Shipments placeholder: tabs, filters and table rows. */
export default function Loading() {
  return (
    <Page>
      <span className="sr-only" role="status">Loading shipments</span>
      <TitleSkeleton actions={2} />
      <div className="mb-4 flex gap-4 border-b border-border pb-3">
        {["w-12", "w-24", "w-20", "w-24", "w-28", "w-20"].map((w, i) => <Skeleton key={i} className={`h-4 ${w}`} />)}
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <Skeleton className="h-9 w-full rounded-[var(--r-md)] lg:w-80" />
        <Skeleton className="h-9 w-36 rounded-[var(--r-md)]" />
        <Skeleton className="h-9 w-28 rounded-[var(--r-md)]" />
      </div>
      <TableSkeleton rows={10} />
    </Page>
  );
}
