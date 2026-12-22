"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { homeFor } from "@/domain/permissions";
import { audit, requestMeta } from "@/server/audit";
import { getDummyHash, verifyPassword } from "@/server/auth/password";
import { rateLimit, resetRateLimit } from "@/server/auth/rate-limit";
import { createSession, destroyCurrentSession } from "@/server/auth/session";
import { CHANGE_PASSWORD_PATH, getAccount } from "@/server/auth/guard";
import { db } from "@/server/db";

export type LoginState = { error?: string; email?: string };

const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(1, "Enter your password").max(200),
  next: z.string().optional(),
});

/** Only same-site relative paths are allowed as post-login redirects. */
function safeNext(next: string | undefined) {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : null;
}

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = LoginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, email: String(formData.get("email") ?? "") };
  const { email, password, next } = parsed.data;

  const meta = await requestMeta();
  const ipLimit = rateLimit(`login:ip:${meta.ip ?? "unknown"}`, 30, 15 * 60_000);
  const userLimit = rateLimit(`login:user:${email}`, 8, 15 * 60_000);
  if (!ipLimit.ok || !userLimit.ok) {
    const minutes = Math.ceil(Math.max(ipLimit.retryAfterMs, userLimit.retryAfterMs) / 60_000);
    return { error: `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, email };
  }

  const user = await db.user.findUnique({ where: { email } });
  const valid = user ? await verifyPassword(user.passwordHash, password) : (await verifyPassword(await getDummyHash(), password), false);

  if (!user || !valid || !user.isActive) {
    await audit({ actorId: user?.id ?? null, action: "auth.login_failed", entityType: "User", entityId: user?.id, after: { email } });
    return { error: user && valid && !user.isActive ? "This account is deactivated." : "Incorrect email or password.", email };
  }

  resetRateLimit(`login:user:${email}`);
  await createSession(user.id, meta);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit({ actorId: user.id, action: "auth.login", entityType: "User", entityId: user.id });
  if (user.mustChangePassword) redirect(CHANGE_PASSWORD_PATH);
  redirect(safeNext(next) ?? homeFor(user.role));
}

export async function logout() {
  const actor = (await getAccount())?.actor;
  await destroyCurrentSession();
  if (actor) await audit({ actorId: actor.id, action: "auth.logout", entityType: "User", entityId: actor.id });
  redirect("/login");
}
