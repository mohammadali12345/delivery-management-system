"use client";
// WhatsApp click-to-chat buttons. Opening a chat is recorded as "initiated" in the
// audit log (rule R9: the system never claims a message was sent).
import { MessageCircle } from "lucide-react";
import { logWhatsAppAction } from "@/app/(app)/whatsapp-actions";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from "@/components/ui/overlays";

export type WaTarget = { label: string; href: string; template: string };
type WaEntity = { type: "Order" | "Merchant" | "User"; id: string };

function open(t: WaTarget, entity: WaEntity) {
  void logWhatsAppAction({ entityType: entity.type, entityId: entity.id, template: t.template }).catch(() => {});
  window.open(t.href, "_blank", "noopener,noreferrer");
}

/** One button when there is a single target, a menu of prepared messages otherwise. */
export function WhatsAppButton({ targets, entity, size }: { targets: WaTarget[]; entity: WaEntity; size?: "sm" }) {
  if (targets.length === 0) return null;
  if (targets.length === 1) {
    return (
      <Button variant="secondary" size={size} onClick={() => open(targets[0]!, entity)}>
        <MessageCircle /> WhatsApp
      </Button>
    );
  }
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="secondary" size={size}><MessageCircle /> WhatsApp</Button>
      </MenuTrigger>
      <MenuContent>
        <MenuLabel>Opens WhatsApp with a prepared message</MenuLabel>
        {targets.map((t) => (
          <MenuItem key={t.template} onSelect={() => open(t, entity)}>{t.label}</MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
