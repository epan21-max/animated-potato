"use client";

import { useTheme } from "next-themes";
import { Toaster as Sonner } from "sonner";

export function Toaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Sonner
      theme={(resolvedTheme as "light" | "dark") ?? "light"}
      position="bottom-right"
      closeButton={false}
      toastOptions={{
        classNames: {
          toast: "!rounded-card !border-line !bg-surface !text-ink !shadow-modal !font-sans !text-[14px]",
          title: "!font-medium",
          description: "!text-ink-muted",
          actionButton: "!bg-ink !text-canvas",
        },
      }}
    />
  );
}
