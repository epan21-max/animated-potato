"use client";

import { PanelLeftOpen } from "lucide-react";
import { useSettingsStore } from "@/lib/client/settings-store";

export function SidebarExpandButton() {
  const collapsed = useSettingsStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useSettingsStore((s) => s.toggleSidebar);
  if (!collapsed) return null;
  return (
    <button
      type="button"
      aria-label="Show sidebar"
      onClick={() => toggleSidebar(false)}
      className="mr-1 hidden h-8 w-8 shrink-0 md:inline-flex items-center justify-center rounded-[6px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
    >
      <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} />
    </button>
  );
}
