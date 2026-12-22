import Link from "next/link";
import { KeyRound, LogOut } from "lucide-react";
import { logout } from "@/app/(auth)/actions";
import { requirePermission } from "@/server/auth/guard";
import { Mark, PreviewLinks, V2Document } from "@/components/v2/shell";
import { initials } from "@/lib/utils";
import { BottomNav } from "@/app/driver/bottom-nav";
import { PRODUCT_NAME } from "@/lib/brand";

export const metadata = { title: { default: "Driver (preview)", template: `%s · Driver · ${PRODUCT_NAME}` } };

/** Midnight Logistics preview of the driver app: same access rule and screens as /driver. */
export default async function DriverPreviewLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePermission("driver_app.access");
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('v2')" }} />
      <V2Document />
      <PreviewLinks />
      <div className="v2 wb-canvas min-h-dvh pb-24">
        <header className="wb-rail sticky top-0 z-30 text-white">
          <div className="mx-auto flex h-14 max-w-lg items-center gap-3 px-4">
            <Mark className="size-7" />
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-ui font-semibold">{actor.name}</div>
              <div className="text-meta text-nav-muted">Driver</div>
            </div>
            <span className="grid size-8 place-items-center rounded-full bg-white/10 text-cap font-semibold">{initials(actor.name)}</span>
            <Link href="/account/password" className="rounded-md p-2 text-nav-muted hover:bg-white/10 hover:text-white" aria-label="Change password" title="Change password"><KeyRound className="size-4" /></Link>
            <form action={logout}>
              <button className="rounded-md p-2 text-nav-muted hover:bg-white/10 hover:text-white" aria-label="Sign out"><LogOut className="size-4" /></button>
            </form>
          </div>
        </header>
        <main className="mx-auto max-w-lg px-4 pt-4">{children}</main>
        <BottomNav />
      </div>
    </>
  );
}
