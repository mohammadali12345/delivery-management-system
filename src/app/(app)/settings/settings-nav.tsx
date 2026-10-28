"use client";

import { usePathname } from "next/navigation";
import { LinkTabs } from "@/components/ui/tabs";

export function SettingsNav() {
  const p = usePathname();
  return (
    <LinkTabs
      id="settings"
      items={[
        { href: "/settings", label: "Company", active: p === "/settings" },
        { href: "/settings/fees", label: "Delivery fees", active: p.startsWith("/settings/fees") },
        { href: "/settings/permissions", label: "Roles & permissions", active: p.startsWith("/settings/permissions") },
      ]}
    />
  );
}
