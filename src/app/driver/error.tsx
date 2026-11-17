"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="grid min-h-[60vh] place-items-center px-6">
      <div className="max-w-md text-center">
        <div className="mx-auto grid size-12 place-items-center rounded-xl bg-danger-soft text-danger">
          <TriangleAlert className="size-6" />
        </div>
        <h1 className="mt-5 text-[18px] font-semibold">Something went wrong</h1>
        <p className="mt-2 text-[13.5px] text-muted">The page couldn&apos;t be loaded. Nothing was changed. Try again, and if it keeps happening, share this reference with support.</p>
        {error.digest && <code className="mt-3 inline-block rounded bg-surface-3 px-2 py-1 font-mono text-[12px] text-muted">{error.digest}</code>}
        <div className="mt-6">
          <Button onClick={reset} variant="secondary">
            <RotateCcw /> Try again
          </Button>
        </div>
      </div>
    </div>
  );
}
