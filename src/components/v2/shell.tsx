"use client";
// Waybill shell, Midnight Logistics (design preview). Same role-filtered navigation and
// header as the current shell. Signature: the navigation is a route — a thin rail with a
// station per screen, and the active station marker travels along it (spring, ≤ 300 ms).
// The rail is a Midnight control-centre in both light and dark mode.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { motion, useReducedMotion } from "motion/react";
import { ArrowLeftRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRODUCT_NAME } from "@/lib/brand";
import { Header, type HeaderUser } from "@/components/shell/header";
import { NAV_ICONS } from "@/components/shell/icons";
import type { NavGroup } from "@/components/shell/nav-config";
import { previewPath } from "@/lib/preview-path";

/**
 * Keeps people inside the preview: links rendered by shared screens point at the current
 * design, so a click on one is routed to its preview twin, and the anchor's href is
 * rewritten on hover / focus so "open in new tab" and the status bar agree. Downloads,
 * exports and the print manifest are left alone (see previewPath).
 */
export function PreviewLinks() {
  const router = useRouter();
  useEffect(() => {
    const anchor = (t: EventTarget | null) => (t instanceof Element ? (t.closest("a[href]") as HTMLAnchorElement | null) : null);
    const twin = (a: HTMLAnchorElement) => {
      if (a.hasAttribute("download") || a.hasAttribute("data-preview-exit") || (a.target && a.target !== "_self")) return null;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return null;
      const path = previewPath(url.pathname);
      return path ? path + url.search + url.hash : null;
    };
    const rewrite = (e: Event) => {
      const a = anchor(e.target);
      const next = a && twin(a);
      if (a && next) a.setAttribute("href", next);
    };
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = anchor(e.target);
      const next = a && twin(a);
      if (!next) return;
      e.preventDefault();
      e.stopPropagation();
      router.push(next);
    };
    document.addEventListener("pointerover", rewrite, true);
    document.addEventListener("focusin", rewrite, true);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("pointerover", rewrite, true);
      document.removeEventListener("focusin", rewrite, true);
      document.removeEventListener("click", click, true);
    };
  }, [router]);
  return null;
}

/** Gives the document the Waybill tokens while a preview layout is mounted (portalled menus included). */
export function V2Document() {
  useEffect(() => {
    document.documentElement.classList.add("v2");
    return () => document.documentElement.classList.remove("v2");
  }, []);
  return null;
}

/** Brand mark: two stations joined by a route. */
export function Mark({ className }: { className?: string }) {
  return (
    <span className={cn("grid size-8 shrink-0 place-items-center rounded-[9px] bg-[linear-gradient(135deg,#2b7fff,#1747a6)] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_0_0_1px_rgb(120_170_255/0.35),0_6px_16px_-6px_rgb(35_123_255/0.7)]", className)} aria-hidden>
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none">
        <path d="M6.5 17.5c0-5 4-5 5.5-5.5s5.5-1 5.5-5.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="0.1 3.2" />
        <circle cx="6.5" cy="17.5" r="2.4" fill="currentColor" />
        <circle cx="17.5" cy="6.5" r="2.4" stroke="currentColor" strokeWidth="1.8" />
      </svg>
    </span>
  );
}

function NavItems({ groups, onNavigate, layoutKey }: { groups: NavGroup[]; onNavigate?: () => void; layoutKey: string }) {
  const pathname = usePathname();
  const reduce = useReducedMotion();
  return (
    <nav className="flex-1 overflow-y-auto px-3 pb-4 scrollbar-thin" aria-label="Main">
      {groups.map((g) => (
        <div key={g.label} className="mt-6 first:mt-2">
          <div className="mb-1 ps-[30px] text-meta font-medium text-subtle">{g.label}</div>
          <ul className="relative">
            {/* the rail */}
            <span className="absolute bottom-3 start-[13px] top-3 w-px bg-[var(--border-strong)]" aria-hidden />
            {g.items.map((item) => {
              const Icon = NAV_ICONS[item.icon]!;
              const href = previewPath(item.href) ?? item.href;
              const active = href === "/preview" ? pathname === "/preview" : pathname === href || pathname.startsWith(`${href}/`);
              return (
                <li key={item.href} className="relative">
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex h-9 items-center gap-2.5 rounded-[var(--r-md)] ps-[30px] pe-2.5 text-body font-medium transition-colors duration-100",
                      active ? "text-fg" : "text-muted hover:text-fg",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId={`${layoutKey}-active`}
                        transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 480, damping: 38, mass: 0.7 }}
                        className="absolute inset-0 rounded-[var(--r-md)] border border-border bg-surface shadow-[var(--highlight),var(--shadow-sm)]"
                        aria-hidden
                      />
                    )}
                    {/* station on the rail */}
                    <span className="absolute start-[9px] top-1/2 grid size-[9px] -translate-y-1/2 place-items-center" aria-hidden>
                      {active ? (
                        <motion.span layoutId={`${layoutKey}-station`} transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 480, damping: 38, mass: 0.7 }} className="size-[9px] rounded-full bg-primary ring-[3px] ring-[var(--primary-soft)]" />
                      ) : (
                        <span className="size-[7px] rounded-full border border-[var(--border-strong)] bg-[var(--bg)] transition-colors group-hover:border-[var(--text-subtle)]" />
                      )}
                    </span>
                    <Icon className={cn("relative size-4 shrink-0", active ? "text-primary" : "text-subtle group-hover:text-muted")} strokeWidth={1.8} />
                    <span className="relative truncate">{item.label}</span>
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
    <div className="flex h-16 items-center gap-3 px-4">
      <Mark />
      <div className="min-w-0 leading-tight">
        <div className="truncate text-ui font-semibold">{PRODUCT_NAME}</div>
        <div className="truncate text-meta text-subtle">{companyName}</div>
      </div>
    </div>
  );
}

function Footer() {
  return (
    <div className="space-y-1 border-t border-border p-3">
      <div className="flex items-center gap-2 px-2.5 py-1 text-meta text-subtle">
        <span className="size-1.5 rounded-full bg-[var(--cyan)] shadow-[0_0_8px_var(--cyan)]" aria-hidden /> Midnight Logistics preview
      </div>
      <Link href="/dashboard" data-preview-exit className="flex h-8 items-center gap-2 rounded-[var(--r-md)] px-2.5 text-meta text-muted transition-colors hover:bg-surface-3 hover:text-fg">
        <ArrowLeftRight className="size-3.5" /> Back to current design
      </Link>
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

  return (
    <div className="v2 wb-canvas flex min-h-dvh">
      {/* Portalled menus and dialogs render under <body>: the document carries the tokens too. */}
      <V2Document />
      <PreviewLinks />
      <aside className="wb-rail sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col border-e border-border lg:flex">
        <Brand companyName={companyName} />
        <NavItems groups={groups} layoutKey="nav" />
        <Footer />
      </aside>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="anim-overlay fixed inset-0 z-50 bg-[rgb(20_18_12/0.45)] backdrop-blur-[2px]" />
          <Dialog.Content className="anim-sheet v2 wb-rail fixed inset-y-0 start-0 z-50 flex w-[288px] max-w-[86vw] flex-col bg-[var(--bg)] shadow-lg focus:outline-none">
            <Dialog.Title className="sr-only">Navigation</Dialog.Title>
            <Dialog.Description className="sr-only">Main navigation</Dialog.Description>
            <div className="flex items-center justify-between pe-3">
              <Brand companyName={companyName} />
              <Dialog.Close className="grid size-9 place-items-center rounded-[var(--r-md)] text-muted hover:bg-surface-3" aria-label="Close navigation"><X className="size-4" /></Dialog.Close>
            </div>
            <NavItems groups={groups} onNavigate={() => setOpen(false)} layoutKey="drawer" />
            <Footer />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <div className="wb-topbar flex min-w-0 flex-1 flex-col">
        <Header user={user} onOpenMobileNav={() => setOpen(true)} searchEnabled={searchEnabled} />
        <main id="main" className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
