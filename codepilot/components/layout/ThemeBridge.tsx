"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";
import { useSettingsStore } from "@/lib/client/settings-store";

/** next-themes owns the <html class>; this keeps it pointed at the user's choice in the settings store. */
export function ThemeBridge() {
  const choice = useSettingsStore((s) => s.theme);
  const { theme, setTheme } = useTheme();
  useEffect(() => {
    if (choice && theme !== choice) setTheme(choice);
  }, [choice, theme, setTheme]);
  return null;
}
