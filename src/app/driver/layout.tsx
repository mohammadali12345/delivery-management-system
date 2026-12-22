import Link from "next/link";
import { KeyRound, LogOut } from "lucide-react";
import { logout } from "@/app/(auth)/actions";
import { requirePermission } from "@/server/auth/guard";
import { BrandMark } from "@/components/shell/brand";
import { initials } from "@/lib/utils";
import { BottomNav } from "./bottom-nav";
import { PRODUCT_NAME } from "@/lib/brand";

export const metadata = { title: { default: "Driver", template: `%s · Driver · ${PRODUCT_NAME}` } };

/** Dedicated mobile-first app for drivers (bottom navigation, large touch targets). */
export default async function DriverLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePermission("driver_app.access");
  return (
    <div className="min-h-dvh bg-bg pb-24">
      <header className="sticky top-0 z-30 bg-nav text-white">
        <div className="mx-auto flex h-14 max-w-lg items-center gap-3 px-4">
          <BrandMark className="size-7" />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[14px] font-semibold">{actor.name}</div>
            <div className="text-[11.5px] text-nav-muted">Driver</div>
          </div>
          <span className="grid size-8 place-items-center rounded-full bg-white/10 text-[11.5px] font-semibold">{initials(actor.name)}</span>
          <Link href="/account/password" className="rounded-md p-2 text-nav-muted hover:bg-white/10 hover:text-white" aria-label="Change password" title="Change password"><KeyRound className="size-4" /></Link>
          <form action={logout}>
            <button className="rounded-md p-2 text-nav-muted hover:bg-white/10 hover:text-white" aria-label="Sign out"><LogOut className="size-4" /></button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-lg px-4 pt-4">{children}</main>
      <BottomNav />
    </div>
  );
}
