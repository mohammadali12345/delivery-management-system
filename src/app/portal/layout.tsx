import Link from "next/link";
import { KeyRound, LogOut } from "lucide-react";
import { logout } from "@/app/(auth)/actions";
import { requirePermission } from "@/server/auth/guard";
import { BrandMark } from "@/components/shell/brand";
import { PortalNav } from "./portal-nav";

export const metadata = { title: { default: "Merchant portal", template: "%s · Merchant portal" } };

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePermission("portal.access");
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-nav-border bg-nav text-white">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center gap-3 px-4 sm:px-6">
          <BrandMark className="size-7" />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[14px] font-semibold">{actor.merchantName}</div>
            <div className="text-[11.5px] text-nav-muted">Merchant portal · {actor.name}</div>
          </div>
          <Link href="/account/password" className="rounded-md p-2 text-nav-muted hover:bg-white/10 hover:text-white" aria-label="Change password" title="Change password"><KeyRound className="size-4" /></Link>
          <form action={logout}>
            <button className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12.5px] text-nav-muted hover:bg-white/10 hover:text-white"><LogOut className="size-4" /> <span className="hidden sm:inline">Sign out</span></button>
          </form>
        </div>
        <PortalNav />
      </header>
      <main className="mx-auto max-w-[1200px] px-4 pb-16 pt-6 sm:px-6">{children}</main>
    </div>
  );
}
