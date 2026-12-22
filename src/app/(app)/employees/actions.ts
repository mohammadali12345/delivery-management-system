"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/server/auth/guard";
import { createUser, setUserActive } from "@/server/modules/users/service";
import { resetUserPassword } from "@/server/modules/users/passwords";

export async function createUserAction(input: Record<string, string>) {
  const r = await createUser((await getActor())!, input);
  if (r.ok) revalidatePath("/employees");
  return r;
}

/** The temporary password is returned once, to the administrator who asked for it. */
export async function resetPasswordAction(userId: string) {
  const r = await resetUserPassword((await getActor())!, userId);
  if (r.ok) revalidatePath("/employees");
  return r;
}

export async function setUserActiveAction(userId: string, isActive: boolean) {
  const r = await setUserActive((await getActor())!, userId, isActive);
  if (r.ok) revalidatePath("/employees");
  return r;
}
