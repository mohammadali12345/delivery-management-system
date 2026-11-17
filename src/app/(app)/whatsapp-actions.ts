"use server";
// Records that a staff member opened a WhatsApp chat (initiated only — WhatsApp
// itself decides whether anything is sent; the system never claims it was).
import { z } from "zod";
import { getActor } from "@/server/auth/guard";
import { audit } from "@/server/audit";

const Schema = z.object({
  entityType: z.enum(["Order", "Merchant", "User"]),
  entityId: z.string().min(1).max(64),
  template: z.string().regex(/^[a-zA-Z]{2,40}$/),
});

export async function logWhatsAppAction(raw: z.input<typeof Schema>) {
  const actor = await getActor();
  if (!actor || actor.role === "MERCHANT") return;
  const input = Schema.safeParse(raw);
  if (!input.success) return;
  await audit({ actorId: actor.id, action: "whatsapp.initiated", entityType: input.data.entityType, entityId: input.data.entityId, after: { template: input.data.template } });
}
