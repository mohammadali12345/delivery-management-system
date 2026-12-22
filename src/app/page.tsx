import { redirect } from "next/navigation";
import { homeFor } from "@/domain/permissions";
import { CHANGE_PASSWORD_PATH, getAccount } from "@/server/auth/guard";

export default async function Root() {
  const account = await getAccount();
  if (!account) redirect("/login");
  redirect(account.mustChangePassword ? CHANGE_PASSWORD_PATH : homeFor(account.actor.role));
}
