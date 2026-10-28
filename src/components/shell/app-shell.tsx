"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { SheetContent } from "@/components/ui/overlays";
import { Header, type HeaderUser } from "./header";
import { NavList, Sidebar } from "./sidebar";
import type { NavGroup } from "./nav-config";
import { BrandMark, BrandWordmark } from "./brand";

export const SIDEBAR_COOKIE = "dms_sidebar";

export function AppShell({
  groups,
  user,
  companyName,
  initialCollapsed,
  searchEnabled,
  children,
}: {
  groups: NavGroup[];
  user: HeaderUser;
  companyName: string;
  initialCollapsed: boolean;
  searchEnabled: boolean;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  const toggle = useCallback(() => {
    setCollapsed((c) => {
      document.cookie = `${SIDEBAR_COOKIE}=${c ? "0" : "1"}; path=/; max-age=31536000; samesite=lax`;
      return !c;
    });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "[" && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA|SELECT/.test(t.tagName) && !t.isContentEditable) toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  // Close the drawer whenever the route changes.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setMobileOpen(false);
  }

  return (
    <div className="flex min-h-dvh">
      <Sidebar groups={groups} companyName={companyName} collapsed={collapsed} onToggle={toggle} />
      <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent title="Navigation">
          <div className="flex h-14 items-center gap-2.5 px-[18px]">
            <BrandMark />
            <div className="flex-1">
              <BrandWordmark companyName={companyName} />
            </div>
            <Dialog.Close className="rounded-md p-1.5 text-nav-muted hover:bg-white/5 hover:text-white" aria-label="Close navigation">
              <X className="size-4" />
            </Dialog.Close>
          </div>
          <NavList groups={groups} layoutGroup="drawer" onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Dialog.Root>
      <div className="flex min-w-0 flex-1 flex-col">
        <Header user={user} onOpenMobileNav={() => setMobileOpen(true)} searchEnabled={searchEnabled} />
        <main id="main" className="min-w-0 flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}
