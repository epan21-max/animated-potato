/** Settings pages shown in the sidebar. Shared by the layout and the sidebar without a module cycle. */
import { Activity, Bell, Bot, Database, Palette, Plug, ShieldCheck, SlidersHorizontal, type LucideIcon } from "lucide-react";
import type { SettingsSection } from "@/lib/settings/schema";

export type SettingsPageId = "appearance" | "capabilities" | "notifications" | "privacy" | "data" | "models" | "agent" | "advanced";

export const SETTINGS_PAGES: { id: SettingsPageId; label: string; description: string; Icon: LucideIcon; resetSection?: SettingsSection }[] = [
  { id: "appearance", label: "Appearance", description: "Theme, typography, layout and motion.", Icon: Palette, resetSection: "appearance" },
  { id: "capabilities", label: "Capabilities", description: "Skills, agent, browser, code execution, workspace.", Icon: SlidersHorizontal, resetSection: "capabilities" },
  { id: "notifications", label: "Notifications", description: "Toasts, sound, desktop alerts, do not disturb.", Icon: Bell, resetSection: "notifications" },
  { id: "privacy", label: "Privacy", description: "Retention, local analytics, export and deletion.", Icon: ShieldCheck, resetSection: "privacy" },
  { id: "data", label: "Data & Storage", description: "Usage, cleanup, backup and restore.", Icon: Database },
  { id: "models", label: "Model Defaults", description: "Chat, agent and classifier models, sampling, context.", Icon: Activity, resetSection: "modelDefaults" },
  { id: "agent", label: "Agent", description: "Step limit, tool permissions, code execution.", Icon: Bot, resetSection: "agent" },
  { id: "advanced", label: "Advanced", description: "API endpoint, rate limit, cache, experimental features.", Icon: Plug, resetSection: "advanced" },
];

