"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_MODEL } from "@/lib/ai/models";
import type { AppSettings } from "@/lib/settings";

export type ThemeChoice = "light" | "dark" | "system";
export type PanelTab = "artifacts" | "files" | "context" | "usage";

interface SettingsState extends AppSettings {
  theme: ThemeChoice;
  sidebarCollapsed: boolean;
  /** True once the server copy of the settings has been applied. */
  synced: boolean;
  // Local-only UI preferences
  panelOpen: boolean;
  panelTab: PanelTab;
  panelWidth: number;
  onboardingDone: boolean;

  setTheme: (theme: ThemeChoice) => void;
  setAutoInvoke: (value: boolean) => void;
  setDefaultModel: (model: string) => void;
  toggleSidebar: (value?: boolean) => void;
  setPanel: (patch: { open?: boolean; tab?: PanelTab; width?: number }) => void;
  togglePanel: (tab?: PanelTab) => void;
  setOnboardingDone: (value: boolean) => void;
  applyServer: (s: Partial<AppSettings>) => void;
  /** Optimistically apply a server-backed setting (persist with `persistSettings`). */
  patch: (patch: Partial<AppSettings>) => void;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  defaultModel: DEFAULT_MODEL,
  autoInvoke: true,
  classifierThreshold: 0.7,
  maxSkillsPerMessage: 3,
  autoDetectArtifacts: true,
  artifactMinLines: 15,
  previewTheme: "light",
  contextWarnPercent: 80,
  autoSummarize: false,
};

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_APP_SETTINGS,
      theme: "system",
      sidebarCollapsed: false,
      synced: false,
      panelOpen: false,
      panelTab: "artifacts",
      panelWidth: 360,
      onboardingDone: false,
      setTheme: (theme) => set({ theme }),
      setAutoInvoke: (autoInvoke) => set({ autoInvoke }),
      setDefaultModel: (defaultModel) => set({ defaultModel }),
      toggleSidebar: (value) => set((s) => ({ sidebarCollapsed: value ?? !s.sidebarCollapsed })),
      setPanel: (patch) => set((s) => ({ ...s, ...(patch.open !== undefined ? { panelOpen: patch.open } : {}), ...(patch.tab !== undefined ? { panelTab: patch.tab } : {}), ...(patch.width !== undefined ? { panelWidth: Math.min(720, Math.max(300, patch.width)) } : {}) })),
      togglePanel: (tab) =>
        set((s) => {
          if (tab === undefined) return { panelOpen: !s.panelOpen };
          // Same tab again toggles the panel closed; another tab switches and keeps it open.
          if (s.panelOpen && s.panelTab === tab) return { panelOpen: false };
          return { panelOpen: true, panelTab: tab };
        }),
      setOnboardingDone: (onboardingDone) => set({ onboardingDone }),
      applyServer: (s) =>
        set((state) => ({
          defaultModel: s.defaultModel ?? state.defaultModel,
          autoInvoke: s.autoInvoke ?? state.autoInvoke,
          classifierThreshold: s.classifierThreshold ?? state.classifierThreshold,
          maxSkillsPerMessage: s.maxSkillsPerMessage ?? state.maxSkillsPerMessage,
          autoDetectArtifacts: s.autoDetectArtifacts ?? state.autoDetectArtifacts,
          artifactMinLines: s.artifactMinLines ?? state.artifactMinLines,
          previewTheme: s.previewTheme ?? state.previewTheme,
          contextWarnPercent: s.contextWarnPercent ?? state.contextWarnPercent,
          autoSummarize: s.autoSummarize ?? state.autoSummarize,
          synced: true,
        })),
      patch: (patch) => set(patch),
    }),
    {
      name: "codepilot-settings",
      // Server render uses the defaults; localStorage is applied after mount (see AppShell)
      // so the first client render matches the HTML and React does not report a hydration mismatch.
      skipHydration: true,
      partialize: (s) => ({
        theme: s.theme,
        sidebarCollapsed: s.sidebarCollapsed,
        defaultModel: s.defaultModel,
        autoInvoke: s.autoInvoke,
        classifierThreshold: s.classifierThreshold,
        maxSkillsPerMessage: s.maxSkillsPerMessage,
        autoDetectArtifacts: s.autoDetectArtifacts,
        artifactMinLines: s.artifactMinLines,
        previewTheme: s.previewTheme,
        contextWarnPercent: s.contextWarnPercent,
        autoSummarize: s.autoSummarize,
        panelOpen: s.panelOpen,
        panelTab: s.panelTab,
        panelWidth: s.panelWidth,
        onboardingDone: s.onboardingDone,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        return { ...current, ...p, synced: false };
      },
    },
  ),
);

/** Keep the SQLite copy in sync. Fire-and-forget; failures surface as a toast where the control lives. */
export async function persistSettings(patch: Partial<AppSettings>) {
  const res = await fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as { settings?: Partial<AppSettings>; message?: string };
  if (!res.ok) throw new Error(data.message ?? "Could not save settings");
  if (data.settings) useSettingsStore.getState().applyServer(data.settings);
  return data;
}
