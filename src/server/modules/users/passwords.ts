// Passwords: an administrator resets someone else's (a generated temporary password,
// shown once), and everyone changes their own. A temporary password only opens the
// change-password page (see getActor in server/auth/guard).
import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { authorize, type Actor } from "@/server/auth/guard";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { rateLimit, resetRateLimit } from "@/server/auth/rate-limit";
import { audit } from "@/server/audit";
import { db } from "@/server/db";

// No look-alikes (0/O, 1/l/I): the password is often read out or typed on a phone.
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function generateTemporaryPassword() {
  const block = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return [block(), block(), block(), block()].join("-");
}

/**
 * Gives a user a new temporary password, signs them out everywhere and makes them choose
 * their own at the next sign-in. The password is returned once and never stored or logged.
 */
export async function resetUserPassword(actor: Actor, userId: string) {
  authorize(actor, "users.manage");
  if (userId === actor.id) return { ok: false as const, error: "Use Change password for your own account" };
  const target = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, role: true } });
  if (!target) return { ok: false as const, error: "User not found" };
  if (target.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") return { ok: false as const, error: "Only a Super Admin can reset a Super Admin's password" };

  const password = generateTemporaryPassword();
  const passwordHash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { passwordHash, mustChangePassword: true } });
    await tx.session.deleteMany({ where: { userId: target.id } });
    await audit({ actorId: actor.id, action: "user.password_reset", entityType: "User", entityId: target.id }, tx);
  });
  // They were probably locked out by failed attempts; let the new password work now.
  resetRateLimit(`login:user:${target.email}`);
  return { ok: true as const, password };
}

export const ChangePasswordSchema = z
  .object({
    current: z.string().min(1, "Enter your current password").max(200),
    next: z.string().min(10, "Use at least 10 characters").max(200),
    confirm: z.string().max(200),
  })
  .refine((v) => v.next === v.confirm, { path: ["confirm"], message: "The new passwords do not match" })
  .refine((v) => v.next !== v.current, { path: ["next"], message: "Choose a password different from the current one" });

export type ChangePasswordResult = { ok: true } | { ok: false; field?: "current" | "next" | "confirm"; error: string };

/** Changes the signed-in user's own password; their other devices are signed out. */
export async function changeOwnPassword(account: { actor: Actor; sessionId: string }, raw: unknown): Promise<ChangePasswordResult> {
  const parsed = ChangePasswordSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, field: issue?.path[0] as "current" | "next" | "confirm" | undefined, error: issue?.message ?? "Invalid input" };
  }
  const userId = account.actor.id;
  const limit = rateLimit(`password:user:${userId}`, 8, 15 * 60_000);
  if (!limit.ok) return { ok: false, error: `Too many attempts. Try again in ${Math.ceil(limit.retryAfterMs / 60_000)} min` };

  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
  if (!(await verifyPassword(user.passwordHash, parsed.data.current))) {
    await audit({ actorId: userId, action: "user.password_change_failed", entityType: "User", entityId: userId });
    return { ok: false, field: "current", error: "That is not your current password" };
  }
  const passwordHash = await hashPassword(parsed.data.next);
  const changed = await db.$transaction(async (tx) => {
    // Only if nobody reset it meanwhile: an administrator's reset must win.
    const { count } = await tx.user.updateMany({ where: { id: userId, passwordHash: user.passwordHash }, data: { passwordHash, mustChangePassword: false } });
    if (!count) return false;
    await tx.session.deleteMany({ where: { userId, id: { not: account.sessionId } } });
    await audit({ actorId: userId, action: "user.password_change", entityType: "User", entityId: userId }, tx);
    return true;
  });
  if (!changed) return { ok: false, error: "Your password was reset by an administrator. Sign in again with the new one" };
  resetRateLimit(`password:user:${userId}`);
  return { ok: true };
}
