"use client";

import Link from "next/link";
import { ArrowLeftRight, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Waybill error state: same message and recovery as the current design, plus a way back to it. */
export default function PreviewError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="grid min-h-[60vh] place-items-center px-6">
      <div className="wb-card max-w-md px-6 py-8 text-center" role="alert">
        <span className="mx-auto grid size-11 place-items-center rounded-full bg-danger-soft text-danger-fg"><TriangleAlert className="size-5" aria-hidden /></span>
        <h1 className="mt-4 text-h3 font-semibold">This page could not be loaded</h1>
        <p className="mt-2 text-body text-muted">Nothing was changed. Try again; if it keeps happening, share this reference with support.</p>
        {error.digest && <code className="wb-code mt-3 inline-block rounded-[var(--r-xs)] border border-border bg-surface-2 px-2 py-0.5 text-meta text-muted">{error.digest}</code>}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button onClick={reset} variant="secondary"><RotateCcw /> Try again</Button>
          <Button asChild variant="ghost"><Link href="/dashboard"><ArrowLeftRight /> Current design</Link></Button>
        </div>
      </div>
    </div>
  );
}
