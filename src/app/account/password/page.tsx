import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { logout } from "@/app/(auth)/actions";
import { homeFor } from "@/domain/permissions";
import { requireAccount } from "@/server/auth/guard";
import { BrandMark } from "@/components/shell/brand";
import { Button } from "@/components/ui/button";
import { ChangePasswordForm } from "./password-form";

export const metadata = { title: "Change password" };

/** Every role, any device: outside the staff, driver and portal shells on purpose. */
export default async function ChangePasswordPage() {
  const { actor, mustChangePassword } = await requireAccount();
  const home = homeFor(actor.role);
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col justify-center px-5 py-10">
      <BrandMark />
      <h1 className="mt-6 text-[22px] font-semibold tracking-[-0.02em]">{mustChangePassword ? "Choose your own password" : "Change password"}</h1>
      <p className="mt-1.5 text-[13.5px] text-muted">
        {mustChangePassword ? "You signed in with a temporary password. Set your own to continue" : "You stay signed in here. Your other devices are signed out"}
      </p>
      <p className="mt-1 text-[13px] text-muted">{actor.email}</p>
      <ChangePasswordForm home={home} temporary={mustChangePassword} />
      <div className="mt-4 flex justify-center">
        {mustChangePassword ? (
          <form action={logout}><Button type="submit" variant="ghost">Sign out</Button></form>
        ) : (
          <Button asChild variant="ghost"><Link href={home}><ArrowLeft className="rtl-flip" /> Back</Link></Button>
        )}
      </div>
    </main>
  );
}
