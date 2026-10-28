import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { homeFor, ROLE_LABELS } from "@/domain/permissions";
import { requireActor } from "@/server/auth/guard";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Access denied" };

export default async function Unauthorized() {
  const actor = await requireActor();
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-sm text-center">
        <div className="mx-auto grid size-12 place-items-center rounded-xl bg-danger-soft text-danger">
          <ShieldAlert className="size-6" />
        </div>
        <h1 className="mt-5 text-[20px] font-semibold tracking-[-0.02em]">You don&apos;t have access to this page</h1>
        <p className="mt-2 text-[13.5px] text-muted">
          Your role ({ROLE_LABELS[actor.role]}) doesn&apos;t include this area. If you need it, ask an administrator.
        </p>
        <Button asChild className="mt-6">
          <Link href={homeFor(actor.role)}>Go to my home</Link>
        </Button>
      </div>
    </div>
  );
}
