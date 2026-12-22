"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAppRouter } from "@/components/shell/use-app-router";
import { useEffect, useRef } from "react";
import { useTheme } from "next-themes";
import { Bell, ChevronRight, KeyRound, LogOut, Menu as MenuIcon, Monitor, Moon, Search, Sun, UserRound } from "lucide-react";
import { logout } from "@/app/(auth)/actions";
import { cn, initials } from "@/lib/utils";
import { Kbd } from "@/components/ui/primitives";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Popover, PopoverContent, PopoverTrigger } from "@/components/ui/overlays";
import { SEGMENT_LABELS } from "./nav-config";

export type HeaderUser = { name: string; email: string; roleLabel: string };

function Breadcrumbs() {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const crumbs = segments.map((seg, i) => ({
    href: `/${segments.slice(0, i + 1).join("/")}`,
    label: SEGMENT_LABELS[seg] ?? (seg.length > 12 ? "Details" : decodeURIComponent(seg)),
  }));
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1 text-[13px]">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li key={c.href} className={cn("flex min-w-0 items-center gap-1", !last && "hidden sm:flex")}>
              {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-subtle rtl-flip" aria-hidden />}
              {last ? (
                <span className="truncate font-medium text-fg" aria-current="page">{c.label}</span>
              ) : (
                <Link href={c.href} className="truncate text-muted transition-colors hover:text-fg">{c.label}</Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function GlobalSearch({ enabled }: { enabled: boolean }) {
  const router = useAppRouter();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ref.current?.focus();
        ref.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!enabled) return null;
  return (
    <form
      role="search"
      className="relative hidden w-full max-w-[340px] md:block"
      onSubmit={(e) => {
        e.preventDefault();
        const q = ref.current?.value.trim();
        if (q) router.push(`/orders?q=${encodeURIComponent(q)}`);
      }}
    >
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
      <input
        ref={ref}
        type="search"
        placeholder="Search orders, barcodes, phones…"
        aria-label="Search orders"
        className="h-9 w-full rounded-md border border-border bg-surface-2 pe-14 ps-9 text-[13px] text-fg transition-[border-color,box-shadow,background-color] placeholder:text-subtle hover:border-border-strong focus:border-primary focus:bg-surface focus:outline-none focus:ring-[3px] focus:ring-[var(--ring)]"
      />
      <span className="pointer-events-none absolute end-2 top-1/2 flex -translate-y-1/2 gap-0.5">
        <Kbd>Ctrl</Kbd>
        <Kbd>K</Kbd>
      </span>
    </form>
  );
}

function ThemeItems() {
  const { theme, setTheme } = useTheme();
  const opts = [
    { v: "light", label: "Light", Icon: Sun },
    { v: "dark", label: "Dark", Icon: Moon },
    { v: "system", label: "System", Icon: Monitor },
  ];
  return (
    <div className="grid grid-cols-3 gap-1 px-1 pb-1">
      {opts.map(({ v, label, Icon }) => (
        <button
          key={v}
          type="button"
          onClick={() => setTheme(v)}
          className={cn(
            "flex flex-col items-center gap-1 rounded-md py-1.5 text-[11.5px] transition-colors",
            theme === v ? "bg-primary-soft text-primary-soft-fg" : "text-muted hover:bg-surface-3",
          )}
          aria-pressed={theme === v}
        >
          <Icon className="size-4" />
          {label}
        </button>
      ))}
    </div>
  );
}

export function Header({ user, onOpenMobileNav, searchEnabled }: { user: HeaderUser; onOpenMobileNav: () => void; searchEnabled: boolean }) {
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface/85 px-4 backdrop-blur-md supports-[backdrop-filter]:bg-surface/75 sm:px-6">
      <button
        type="button"
        onClick={onOpenMobileNav}
        className="-ms-1.5 rounded-md p-1.5 text-muted transition-colors hover:bg-surface-3 hover:text-fg lg:hidden"
        aria-label="Open navigation"
      >
        <MenuIcon className="size-5" />
      </button>
      <div className="min-w-0 flex-1">
        <Breadcrumbs />
      </div>
      <GlobalSearch enabled={searchEnabled} />
      <div className="flex items-center gap-1">
        <Popover>
          <PopoverTrigger className="relative rounded-md p-2 text-muted transition-colors hover:bg-surface-3 hover:text-fg" aria-label="Notifications">
            <Bell className="size-[18px]" />
          </PopoverTrigger>
          <PopoverContent className="w-72">
            <div className="flex items-center gap-2 text-[13px] font-semibold">
              Notifications
              <span className="rounded bg-neutral-soft px-1.5 py-px text-[10.5px] font-medium text-neutral-fg">Not available yet</span>
            </div>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
              Real-time notifications are planned for a later phase. Items needing attention are listed on the dashboard.
            </p>
          </PopoverContent>
        </Popover>
        <Menu>
          <MenuTrigger className="ms-1 flex items-center gap-2 rounded-full p-0.5 transition-shadow hover:ring-4 hover:ring-surface-3 focus-visible:outline-2" aria-label="Account menu">
            <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-[#e0e3ff] to-[#c7cbfa] text-[12px] font-semibold text-[#3730a3] dark:from-[#2b2a5e] dark:to-[#1f1e47] dark:text-[#c3c2ff]">
              {initials(user.name)}
            </span>
          </MenuTrigger>
          <MenuContent className="w-60">
            <div className="px-2 py-2">
              <div className="truncate text-[13px] font-semibold">{user.name}</div>
              <div className="truncate text-[12px] text-muted">{user.email}</div>
              <div className="mt-1.5 inline-flex items-center gap-1 rounded bg-primary-soft px-1.5 py-px text-[11px] font-medium text-primary-soft-fg">
                <UserRound className="size-3" /> {user.roleLabel}
              </div>
            </div>
            <MenuSeparator />
            <MenuLabel>Theme</MenuLabel>
            <ThemeItems />
            <MenuSeparator />
            <MenuItem asChild><Link href="/account/password"><KeyRound /> Change password</Link></MenuItem>
            <form action={logout}>
              <MenuItem asChild onSelect={(e) => e.preventDefault()}>
                <button type="submit" className="w-full">
                  <LogOut /> Sign out
                </button>
              </MenuItem>
            </form>
          </MenuContent>
        </Menu>
      </div>
    </header>
  );
}
