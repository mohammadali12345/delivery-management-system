import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Boxes, ScanLine, ShieldCheck, Wallet } from "lucide-react";
import { homeFor, ROLE_LABELS } from "@/domain/permissions";
import { CHANGE_PASSWORD_PATH, getAccount } from "@/server/auth/guard";
import { db } from "@/server/db";
import { BrandMark } from "@/components/shell/brand";
import { sp, type SearchParams } from "@/lib/utils";
import { LoginForm } from "./login-form";
import { PRODUCT_NAME } from "@/lib/brand";

export const metadata: Metadata = { title: "Sign in" };

async function devAccounts() {
  if (process.env.NODE_ENV === "production") return [];
  const users = await db.user.findMany({
    where: { email: { endsWith: "@dev.local" }, isActive: true },
    orderBy: { createdAt: "asc" },
    select: { email: true, role: true, name: true },
    take: 20,
  });
  // One account per role is enough for the hint panel.
  const seen = new Set<string>();
  return users.filter((u) => (seen.has(u.role) ? false : (seen.add(u.role), true)));
}

const FEATURES = [
  { icon: ScanLine, title: "Scan-verified custody", text: "Every handover from merchant to recipient is recorded." },
  { icon: Wallet, title: "Ledger-grade accounting", text: "Double-entry, append-only, USD and LBP kept apart." },
  { icon: ShieldCheck, title: "Role-based access", text: "Each team sees exactly what it needs — enforced server-side." },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const account = await getAccount();
  if (account) redirect(account.mustChangePassword ? CHANGE_PASSWORD_PATH : homeFor(account.actor.role));
  const params = await searchParams;
  const accounts = await devAccounts();

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <aside className="relative hidden overflow-hidden bg-nav lg:flex lg:flex-col">
        <div className="grid-bg absolute inset-0 [mask-image:radial-gradient(80%_70%_at_30%_30%,black,transparent)]" />
        <div className="absolute -left-40 -top-40 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgb(109_106_245/0.35),transparent)]" />
        <div className="absolute -bottom-48 right-[-120px] size-[480px] rounded-full bg-[radial-gradient(closest-side,rgb(16_185_129/0.14),transparent)]" />
        <div className="relative flex items-center gap-2.5 px-12 pt-10">
          <BrandMark />
          <span className="text-[15px] font-semibold tracking-[-0.01em] text-white">{PRODUCT_NAME}</span>
        </div>
        <div className="relative mt-auto px-12 pb-14">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[12px] text-nav-text">
            <Boxes className="size-3.5 text-[#a5a3ff]" /> Delivery operations platform
          </div>
          <h1 className="max-w-md text-[34px] font-semibold leading-[1.12] tracking-[-0.03em] text-white">
            Every package, every dollar, accounted for.
          </h1>
          <p className="mt-4 max-w-md text-[14.5px] leading-relaxed text-nav-text/80">
            From merchant pickup to warehouse verification, dispatch, delivery and cash reconciliation — in one calm control room.
          </p>
          <ul className="mt-10 grid max-w-lg gap-5">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex gap-3.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/[0.04]">
                  <f.icon className="size-4 text-[#a5a3ff]" />
                </span>
                <div>
                  <div className="text-[13.5px] font-medium text-white">{f.title}</div>
                  <div className="text-[13px] text-nav-muted">{f.text}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="flex items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-[380px]">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <BrandMark />
            <span className="text-[15px] font-semibold">{PRODUCT_NAME}</span>
          </div>
          <h2 className="text-[24px] font-semibold tracking-[-0.025em]">Sign in</h2>
          <p className="mt-1.5 text-[13.5px] text-muted">Use the account your administrator created for you.</p>
          <LoginForm next={sp(params, "next")} />
          <p className="mt-4 text-center text-[12.5px] text-muted">Forgot your password? Ask your administrator to reset it</p>

          {accounts.length > 0 && (
            <div className="mt-8 rounded-lg border border-dashed border-border-strong bg-surface-2 p-4">
              <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-warning-fg">
                <span className="size-1.5 rounded-full bg-warning" /> Development accounts
              </div>
              <p className="mt-1.5 text-[12.5px] text-muted">
                Shown only in development. Password for all of them: the <code className="rounded bg-surface-3 px-1 font-mono text-[11.5px]">SEED_DEV_PASSWORD</code> value in your local <code className="rounded bg-surface-3 px-1 font-mono text-[11.5px]">.env</code>.
              </p>
              <ul className="mt-3 grid gap-1">
                {accounts.map((a) => (
                  <li key={a.email} className="flex items-center justify-between gap-3 text-[12.5px]">
                    <code className="truncate font-mono text-fg" data-dev-email={a.email}>{a.email}</code>
                    <span className="shrink-0 text-muted">{ROLE_LABELS[a.role]}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
