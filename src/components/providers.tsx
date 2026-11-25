"use client";

import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";
import { usePathname } from "next/navigation";
import { Toaster } from "sonner";
import { Tooltip } from "radix-ui";

export function Providers({ children }: { children: React.ReactNode }) {
  // The Waybill preview keeps its own theme setting: Midnight (dark) unless the user picks
  // Light there. The current design keeps its own setting and default, untouched.
  const preview = (usePathname() ?? "").startsWith("/preview");
  return (
    <ThemeProvider
      key={preview ? "wb" : "v1"}
      attribute="class"
      storageKey={preview ? "wb-theme" : "theme"}
      defaultTheme={preview ? "dark" : "light"}
      enableSystem
      disableTransitionOnChange
    >
      <MotionConfig reducedMotion="user">
        <Tooltip.Provider delayDuration={300} skipDelayDuration={100}>
          {children}
        </Tooltip.Provider>
      </MotionConfig>
      <Toaster
        position="bottom-right"
        toastOptions={{
          classNames: {
            toast: "!bg-surface !text-fg !border !border-border !shadow-lg !rounded-xl !font-sans",
            description: "!text-muted",
          },
        }}
      />
    </ThemeProvider>
  );
}
