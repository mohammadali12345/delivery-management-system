"use client";
// Keeps a server-rendered page current while it is open: re-renders it on the server
// every `seconds` while the tab is visible, and right away when the tab regains focus.
// Server data is re-read with the viewer's own permissions; nothing is cached here.
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function LiveRefresh({ seconds = 15 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const id = window.setInterval(tick, seconds * 1000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, seconds]);
  return null;
}
