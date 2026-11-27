"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/server/auth/guard";
import { addFeeRule, endFeeRule, saveCompany } from "@/server/modules/settings/service";

export async function saveCompanyAction(input: Record<string, string>) {
  const r = await saveCompany((await getActor())!, input);
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function addFeeRuleAction(input: Record<string, string>) {
  const r = await addFeeRule((await getActor())!, input);
  if (r.ok) revalidatePath("/settings/fees");
  return r;
}

export async function endFeeRuleAction(id: string) {
  const r = await endFeeRule((await getActor())!, id);
  if (r.ok) revalidatePath("/settings/fees");
  return r;
}

type PermResult = { ok: true } | { ok: false; error: string };
async function permAction(fn: (actor: Awaited<ReturnType<typeof getActor>>) => Promise<unknown>): Promise<PermResult> {
  const { ForbiddenError, UnauthenticatedError } = await import("@/server/auth/guard");
  const { PermissionsError } = await import("@/server/modules/settings/permissions");
  try {
    await fn(await getActor());
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    if (e instanceof ForbiddenError || e instanceof UnauthenticatedError) return { ok: false, error: "Only a Super Admin can change permissions" };
    if (e instanceof PermissionsError) return { ok: false, error: e.message };
    if (e instanceof Error && e.name === "ZodError") return { ok: false, error: "Invalid permission list" };
    throw e;
  }
}

export async function updateRolePermissionsAction(role: string, permissions: string[]) {
  const { updateRolePermissions } = await import("@/server/modules/settings/permissions");
  return permAction((actor) => updateRolePermissions(actor, { role: role as never, permissions: permissions as never }));
}

export async function resetRolePermissionsAction(role: string) {
  const { resetRolePermissions } = await import("@/server/modules/settings/permissions");
  return permAction((actor) => resetRolePermissions(actor, role as never));
}
