"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";
import { stripPreview } from "@/lib/preview-path";

const ITEMS = [
  { href: "/portal", label: "Overview" },
  { href: "/portal/orders", label: "My orders" },
  { href: "/portal/returns", label: "Returns" },
  { href: "/portal/statements", label: "Statements" },
];

export function PortalNav() {
  const p = stripPreview(usePathname());
  return (
    <nav className="mx-auto flex max-w-[1200px] gap-1 overflow-x-auto px-3 sm:px-5">
      {ITEMS.map((i) => {
        const active = i.href === "/portal" ? p === i.href : p.startsWith(i.href);
        return (
          <Link key={i.href} href={i.href} className={cn("relative px-3 py-2.5 text-[13px] font-medium transition-colors", active ? "text-white" : "text-nav-muted hover:text-white")}>
            {i.label}
            {active && <motion.span layoutId="portal-tab" className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[var(--cyan,#8b89ff)]" />}
          </Link>
        );
      })}
    </nav>
  );
}
