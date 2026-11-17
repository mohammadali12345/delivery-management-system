import { Skeleton } from "@/components/ui/primitives";

/** Mobile-shaped placeholder while a driver page loads. */
export default function Loading() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-7 w-32" />
      <div className="grid grid-cols-3 gap-2.5">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-[84px] rounded-xl" />)}
      </div>
      {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[112px] rounded-xl" />)}
    </div>
  );
}
