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
