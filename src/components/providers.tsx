"use client";

import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";
import { Toaster } from "sonner";
import { Tooltip } from "radix-ui";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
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
