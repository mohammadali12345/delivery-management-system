"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Banknote, House, Package, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { stripPreview } from "@/lib/preview-path";

const ITEMS = [
  { href: "/driver", label: "Today", Icon: House },
  { href: "/driver/orders", label: "Orders", Icon: Package },
  { href: "/driver/returns", label: "Returns", Icon: Undo2 },
  { href: "/driver/cash", label: "Cash", Icon: Banknote },
];

export function BottomNav() {
  const path = stripPreview(usePathname());
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md" aria-label="Driver">
      <ul className="mx-auto grid max-w-lg grid-cols-4">
        {ITEMS.map(({ href, label, Icon }) => {
          const active = href === "/driver" ? path === href : path.startsWith(href);
          return (
            <li key={href}>
              <Link href={href} aria-current={active ? "page" : undefined} className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors", active ? "text-primary" : "text-muted")}>
                {active && <motion.span layoutId="driver-tab" className="absolute top-0 h-0.5 w-10 rounded-full bg-primary" />}
                <Icon className="size-[21px]" strokeWidth={active ? 2.2 : 1.8} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
