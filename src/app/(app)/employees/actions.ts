"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/server/auth/guard";
import { createUser, setUserActive } from "@/server/modules/users/service";

export async function createUserAction(input: Record<string, string>) {
  const r = await createUser((await getActor())!, input);
  if (r.ok) revalidatePath("/employees");
  return r;
}

export async function setUserActiveAction(userId: string, isActive: boolean) {
  const r = await setUserActive((await getActor())!, userId, isActive);
  if (r.ok) revalidatePath("/employees");
  return r;
}
