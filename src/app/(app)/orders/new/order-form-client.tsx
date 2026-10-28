"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/primitives";

/** The quick-entry form depends on browser storage, so it renders on the client only. */
export const OrderFormClient = dynamic(() => import("./order-form").then((m) => m.OrderForm), {
  ssr: false,
  loading: () => (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-4 rounded-lg border border-border bg-surface p-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        ))}
      </div>
      <Skeleton className="h-48 rounded-lg" />
    </div>
  ),
});
