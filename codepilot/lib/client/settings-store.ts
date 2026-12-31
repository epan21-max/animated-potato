"use client";

/** Compatibility entry point: the settings store moved to lib/settings/store.ts (nested document + server sync). */
export { useSettingsStore, SECTION_META, type ThemeChoice, type PanelTab, type SettingsState } from "@/lib/settings/store";
