"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { ChevronsLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/overlays";
import type { NavGroup } from "./nav-config";
import { NAV_ICONS } from "./icons";
import { BrandMark, BrandWordmark } from "./brand";

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function NavList({
  groups,
  collapsed = false,
  onNavigate,
  layoutGroup = "sidebar",
}: {
  groups: NavGroup[];
  collapsed?: boolean;
  onNavigate?: () => void;
  layoutGroup?: string;
}) {
  const pathname = usePathname();
  return (
    <nav className="nav-scroll flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
      {groups.map((group) => (
        <div key={group.label} className="mt-5 first:mt-2">
          <div
            className={cn(
              "mb-1.5 h-4 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-nav-muted transition-opacity duration-200",
              collapsed && "opacity-0",
            )}
          >
            {group.label}
          </div>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const Icon = NAV_ICONS[item.icon]!;
              const active = isActive(pathname, item.href);
              const link = (
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group relative flex h-9 items-center gap-3 rounded-md px-2.5 text-[13.5px] font-medium transition-colors duration-150",
                    active ? "text-white" : "text-nav-text/80 hover:bg-white/[0.045] hover:text-white",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId={`${layoutGroup}-active`}
                      className="absolute inset-0 rounded-md bg-white/[0.08] shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]"
                      transition={{ type: "spring", stiffness: 500, damping: 40 }}
                    />
                  )}
                  {active && (
                    <motion.span
                      layoutId={`${layoutGroup}-bar`}
                      className="absolute inset-y-2 start-0 w-[3px] rounded-full bg-[#8b89ff]"
                      transition={{ type: "spring", stiffness: 500, damping: 40 }}
                    />
                  )}
                  <Icon
                    className={cn("relative size-[17px] shrink-0 transition-colors", active ? "text-[#a5a3ff]" : "text-nav-muted group-hover:text-nav-text")}
                    strokeWidth={1.8}
                  />
                  <span className={cn("relative flex-1 truncate transition-opacity duration-200", collapsed && "opacity-0")}>{item.label}</span>
                  {item.status === "preview" && !collapsed && (
                    <span className="relative rounded bg-white/[0.06] px-1.5 py-px text-[10px] font-medium text-nav-muted">Soon</span>
                  )}
                </Link>
              );
              return (
                <li key={item.href}>
                  {collapsed ? (
                    <Tip content={item.label} side="right">
                      {link}
                    </Tip>
                  ) : (
                    link
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Sidebar({
  groups,
  companyName,
  collapsed,
  onToggle,
}: {
  groups: NavGroup[];
  companyName: string;
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? 68 : 248 }}
      transition={{ type: "spring", stiffness: 380, damping: 38 }}
      className="sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-e border-nav-border bg-nav lg:flex"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(120%_80%_at_0%_0%,rgb(109_106_245/0.16),transparent_60%)]" />
      <div className="relative flex h-14 items-center gap-2.5 px-[18px]">
        <BrandMark />
        <div className={cn("min-w-0 flex-1 transition-opacity duration-200", collapsed && "opacity-0")}>
          <BrandWordmark companyName={companyName} />
        </div>
      </div>
      <NavList groups={groups} collapsed={collapsed} />
      <div className="relative border-t border-nav-border p-3">
        <button
          type="button"
          onClick={onToggle}
          className="flex h-8 w-full items-center gap-3 rounded-md px-2.5 text-[12.5px] text-nav-muted transition-colors hover:bg-white/[0.045] hover:text-nav-text"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <motion.span animate={{ rotate: collapsed ? 180 : 0 }} transition={{ duration: 0.2 }} className="grid">
            <ChevronsLeft className="size-4 rtl-flip" />
          </motion.span>
          <span className={cn("transition-opacity", collapsed && "opacity-0")}>Collapse</span>
          <span className={cn("ms-auto font-mono text-[10.5px] opacity-70 transition-opacity", collapsed && "opacity-0")}>[</span>
        </button>
      </div>
    </motion.aside>
  );
}
