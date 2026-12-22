"use server";

import { redirect } from "next/navigation";
import { getAccount } from "@/server/auth/guard";
import { changeOwnPassword, type ChangePasswordResult } from "@/server/modules/users/passwords";

/** Works with a temporary password too, so it reads the account rather than the actor. */
export async function changePasswordAction(input: { current: string; next: string; confirm: string }): Promise<ChangePasswordResult> {
  const account = await getAccount();
  if (!account) redirect("/login");
  return changeOwnPassword(account, input);
}
