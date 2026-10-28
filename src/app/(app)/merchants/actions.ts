"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/server/auth/guard";
import { saveMerchant } from "@/server/modules/merchants/service";

export async function saveMerchantAction(input: Record<string, string>, id?: string) {
  const result = await saveMerchant((await getActor())!, input, id);
  if (result.ok) {
    revalidatePath("/merchants");
    revalidatePath(`/merchants/${result.data.id}`);
  }
  return result;
}
