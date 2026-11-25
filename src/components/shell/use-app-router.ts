"use client";
import { useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { withinPreview } from "@/lib/preview-path";

/**
 * useRouter() for screens shared by the current design and the Midnight preview: push and
 * replace keep the user inside the preview when they are in it. Elsewhere it is the plain router.
 */
export function useAppRouter(): ReturnType<typeof useRouter> {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  return useMemo(
    () => ({
      ...router,
      push: (href, options) => router.push(withinPreview(pathname, href), options),
      replace: (href, options) => router.replace(withinPreview(pathname, href), options),
      prefetch: (href, options) => router.prefetch(withinPreview(pathname, href), options),
    }),
    [router, pathname],
  );
}
