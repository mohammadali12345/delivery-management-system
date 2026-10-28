import { redirect } from "next/navigation";
import { homeFor } from "@/domain/permissions";
import { getActor } from "@/server/auth/guard";

export default async function Root() {
  const actor = await getActor();
  redirect(actor ? homeFor(actor.role) : "/login");
}
