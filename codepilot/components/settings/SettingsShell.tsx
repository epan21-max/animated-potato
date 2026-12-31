"use client";

import { usePathname } from "next/navigation";
import { SettingsLayout } from "@/components/settings/SettingsLayout";
import type { SettingsPageId } from "@/components/settings/pages";

/** Derives the current settings page from the URL and renders the shell around the page content. */
export function SettingsShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const page = (pathname.split("/")[2] ?? "appearance") as SettingsPageId;
  return <SettingsLayout page={page}>{children}</SettingsLayout>;
}
