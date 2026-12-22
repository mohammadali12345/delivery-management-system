import Link from "next/link";
import { KeyRound, LogOut } from "lucide-react";
import { logout } from "@/app/(auth)/actions";
import { requirePermission } from "@/server/auth/guard";
import { Mark, PreviewLinks, V2Document } from "@/components/v2/shell";
import { PortalNav } from "@/app/portal/portal-nav";

export const metadata = { title: { default: "Merchant portal (preview)", template: "%s · Merchant portal" } };

/** Midnight Logistics preview of the merchant portal: same access rule and screens as /portal. */
export default async function PortalPreviewLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePermission("portal.access");
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('v2')" }} />
      <V2Document />
      <PreviewLinks />
      <div className="v2 wb-canvas min-h-dvh">
        <header className="wb-rail sticky top-0 z-30 border-b border-nav-border text-white">
          <div className="mx-auto flex h-14 max-w-[1200px] items-center gap-3 px-4 sm:px-6">
            <Mark className="size-7" />
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-ui font-semibold">{actor.merchantName}</div>
              <div className="text-meta text-nav-muted">Merchant portal · {actor.name}</div>
            </div>
            <Link href="/account/password" className="rounded-md p-2 text-nav-muted hover:bg-white/10 hover:text-white" aria-label="Change password" title="Change password"><KeyRound className="size-4" /></Link>
            <form action={logout}>
              <button className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-meta text-nav-muted hover:bg-white/10 hover:text-white"><LogOut className="size-4" /> <span className="hidden sm:inline">Sign out</span></button>
            </form>
          </div>
          <PortalNav />
        </header>
        <main className="mx-auto max-w-[1200px] px-4 pb-16 pt-6 sm:px-6">{children}</main>
      </div>
    </>
  );
}
