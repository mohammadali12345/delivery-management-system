"use client";
// v2 "Manifest" shell (design preview). Same role-filtered navigation and header
// as the current shell; quieter light sidebar and an inset work canvas.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { ArrowLeftRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRODUCT_NAME } from "@/lib/brand";
import { Header, type HeaderUser } from "@/components/shell/header";
import { NAV_ICONS } from "@/components/shell/icons";
import type { NavGroup } from "@/components/shell/nav-config";

/** Screens that already have a v2 version open inside the preview. */
export const PREVIEW_ROUTES: Record<string, string> = { "/dashboard": "/preview", "/orders": "/preview/orders", "/warehouse": "/preview/warehouse" };

function Mark() {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-[var(--text)] text-[var(--bg)]" aria-hidden>
      <svg viewBox="0 0 24 24" className="size-[15px]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 17V7a3 3 0 0 1 3-3h5a4 4 0 0 1 0 8H8" />
        <path d="m11 12 6 8" />
      </svg>
    </span>
  );
}

function NavItems({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex-1 overflow-y-auto px-2.5 pb-4 scrollbar-thin" aria-label="Main">
      {groups.map((g) => (
        <div key={g.label} className="mt-5 first:mt-1">
          <div className="overline mb-1 px-2.5">{g.label}</div>
          <ul className="space-y-px">
            {g.items.map((item) => {
              const Icon = NAV_ICONS[item.icon]!;
              const href = PREVIEW_ROUTES[item.href] ?? item.href;
              const active = href === "/preview" ? pathname === "/preview" : pathname === href || pathname.startsWith(`${href}/`);
              return (
                <li key={item.href}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors duration-100",
                      active ? "bg-surface text-fg shadow-sm" : "text-muted hover:bg-[var(--surface-3)] hover:text-fg",
                    )}
                  >
                    <Icon className={cn("size-4 shrink-0", active ? "text-primary" : "text-subtle")} strokeWidth={1.9} />
                    <span className="truncate">{item.label}</span>
                    {!PREVIEW_ROUTES[item.href] && <span className="ms-auto text-[10px] font-medium text-subtle" title="Opens the current design">v1</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Brand({ companyName }: { companyName: string }) {
  return (
    <div className="flex h-14 items-center gap-2.5 px-4">
      <Mark />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-[13.5px] font-semibold tracking-[-0.01em]">{PRODUCT_NAME}</div>
        <div className="truncate text-[11.5px] text-subtle">{companyName}</div>
      </div>
    </div>
  );
}

export function V2Shell({ groups, user, companyName, searchEnabled, children }: { groups: NavGroup[]; user: HeaderUser; companyName: string; searchEnabled: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const [last, setLast] = useState(pathname);
  if (last !== pathname) {
    setLast(pathname);
    setOpen(false);
  }
  // Portalled menus and dialogs render under <body>: give the document the v2 tokens too.
  useEffect(() => {
    document.documentElement.classList.add("v2");
    return () => document.documentElement.classList.remove("v2");
  }, []);

  return (
    <div className="v2 flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col lg:flex">
        <Brand companyName={companyName} />
        <NavItems groups={groups} />
        <div className="p-2.5">
          <Link href="/dashboard" className="flex h-8 items-center gap-2 rounded-md px-2.5 text-[12.5px] text-muted transition-colors hover:bg-[var(--surface-3)] hover:text-fg">
            <ArrowLeftRight className="size-3.5" /> Back to current design
          </Link>
        </div>
      </aside>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="anim-overlay fixed inset-0 z-50 bg-black/40" />
          <Dialog.Content className="anim-sheet v2 fixed inset-y-0 start-0 z-50 flex w-[272px] max-w-[85vw] flex-col bg-[var(--bg)] shadow-lg focus:outline-none">
            <Dialog.Title className="sr-only">Navigation</Dialog.Title>
            <Dialog.Description className="sr-only">Main navigation</Dialog.Description>
            <div className="flex items-center justify-between pe-3">
              <Brand companyName={companyName} />
              <Dialog.Close className="rounded-md p-1.5 text-muted hover:bg-[var(--surface-3)]" aria-label="Close navigation"><X className="size-4" /></Dialog.Close>
            </div>
            <NavItems groups={groups} onNavigate={() => setOpen(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {/* Inset work canvas */}
      <div className="flex min-w-0 flex-1 flex-col lg:py-2 lg:pe-2">
        <div className="flex min-h-0 flex-1 flex-col bg-surface lg:overflow-hidden lg:rounded-[12px] lg:border lg:border-border lg:shadow-sm">
          <div className="flex items-center justify-center gap-2 border-b border-border bg-primary-soft px-4 py-1.5 text-[12px] text-primary-soft-fg">
            <span className="font-semibold">Design preview</span>
            <span className="hidden sm:inline">· real data, same permissions · nothing in the current design has changed</span>
          </div>
          <Header user={user} onOpenMobileNav={() => setOpen(true)} searchEnabled={searchEnabled} />
          <main id="main" className="min-w-0 flex-1 lg:overflow-y-auto">{children}</main>
        </div>
      </div>
    </div>
  );
}
