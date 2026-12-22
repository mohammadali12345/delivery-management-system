import "server-only";
import { z } from "zod";
import { authorize, type Actor } from "@/server/auth/guard";
import { hashPassword } from "@/server/auth/password";
import { revokeAllSessions } from "@/server/auth/session";
import { audit } from "@/server/audit";
import { db } from "@/server/db";

export const CreateUserSchema = z
  .object({
    name: z.string().trim().min(2, "Enter a name").max(120),
    email: z.string().trim().toLowerCase().email("Enter a valid email"),
    phone: z.string().trim().max(32).optional().transform((v) => v || null),
    role: z.enum(["SUPER_ADMIN", "OPS_MANAGER", "DATA_ENTRY", "PICKUP", "WAREHOUSE", "DRIVER", "ACCOUNTANT", "MERCHANT"]),
    merchantId: z.string().optional().transform((v) => v || null),
    password: z.string().min(10, "At least 10 characters").max(200),
  })
  .refine((u) => (u.role === "MERCHANT") === !!u.merchantId, { message: "Merchant users must be linked to a merchant (and only they)", path: ["merchantId"] });

export async function createUser(actor: Actor, raw: unknown) {
  authorize(actor, "users.manage");
  const parsed = CreateUserSchema.safeParse(raw);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const u = parsed.data;
  if (u.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") return { ok: false as const, error: "Only a Super Admin can create Super Admins" };
  if (await db.user.findUnique({ where: { email: u.email } })) return { ok: false as const, error: "A user with this email already exists" };

  const user = await db.user.create({
    data: { name: u.name, email: u.email, phone: u.phone, role: u.role, merchantId: u.merchantId, passwordHash: await hashPassword(u.password), mustChangePassword: true },
  });
  if (u.role === "DRIVER") await db.driverProfile.create({ data: { userId: user.id } });
  await audit({ actorId: actor.id, action: "user.create", entityType: "User", entityId: user.id, after: { email: u.email, role: u.role } });
  return { ok: true as const, id: user.id };
}

export async function setUserActive(actor: Actor, userId: string, isActive: boolean) {
  authorize(actor, "users.manage");
  if (userId === actor.id) return { ok: false as const, error: "You cannot deactivate your own account" };
  const target = await db.user.findUnique({ where: { id: userId } });
  if (!target) return { ok: false as const, error: "User not found" };
  if (target.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN") return { ok: false as const, error: "Only a Super Admin can change a Super Admin" };
  await db.user.update({ where: { id: userId }, data: { isActive } });
  if (!isActive) await revokeAllSessions(userId);
  await audit({ actorId: actor.id, action: isActive ? "user.activate" : "user.deactivate", entityType: "User", entityId: userId });
  return { ok: true as const };
}

export async function listUsers(actor: Actor, f: { q?: string; role?: string }) {
  authorize(actor, "users.view");
  return db.user.findMany({
    where: {
      AND: [
        f.q ? { OR: [{ name: { contains: f.q, mode: "insensitive" } }, { email: { contains: f.q, mode: "insensitive" } }] } : {},
        f.role ? { role: f.role as never } : {},
      ],
    },
    orderBy: [{ isActive: "desc" }, { role: "asc" }, { name: "asc" }],
    select: { id: true, name: true, email: true, phone: true, role: true, isActive: true, mustChangePassword: true, lastLoginAt: true, createdAt: true, merchant: { select: { name: true } } },
  });
}
