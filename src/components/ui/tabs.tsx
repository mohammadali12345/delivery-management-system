"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

/** URL-driven tabs with an animated underline. */
export function LinkTabs({ items, id = "tabs" }: { items: { href: string; label: React.ReactNode; active: boolean; count?: number }[]; id?: string }) {
  return (
    <div className="scrollbar-thin -mx-1 mb-5 overflow-x-auto border-b border-border px-1">
      <nav className="flex gap-1" role="tablist">
        {items.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            scroll={false}
            role="tab"
            aria-selected={t.active}
            className={cn(
              "relative inline-flex h-10 items-center gap-2 whitespace-nowrap px-3 text-[13.5px] font-medium transition-colors",
              t.active ? "text-fg" : "text-muted hover:text-fg",
            )}
          >
            {t.label}
            {t.count !== undefined && (
              <span className={cn("tabular rounded-full px-1.5 py-px text-[11px]", t.active ? "bg-primary-soft text-primary-soft-fg" : "bg-surface-3 text-muted")}>{t.count}</span>
            )}
            {t.active && <motion.span layoutId={`${id}-underline`} className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
          </Link>
        ))}
      </nav>
    </div>
  );
}
