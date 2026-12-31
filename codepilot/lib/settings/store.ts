"use client";

/**
 * Client settings store (Zustand + persist to localStorage as "codepilot-settings").
 * The nested `settings` document is the single source of truth. Server-scoped
 * sections (capabilities, privacy, modelDefaults, agent) are mirrored to SQLite
 * through PATCH /api/settings with a 300ms debounce; UI sections stay local but
 * are mirrored too so backups are complete. On load the server copy wins for
 * server sections, localStorage wins for UI sections.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { DEFAULT_SETTINGS, setDeep, type Settings, type SettingsSection } from "@/lib/settings/schema";

export type ThemeChoice = "light" | "dark" | "system";
export type PanelTab = "artifacts" | "files" | "context" | "usage";

export const SERVER_SECTIONS: SettingsSection[] = ["capabilities", "privacy", "modelDefaults", "agent"];

interface SaveState {
  /** "idle" | "saving" | "saved" | "error" */
  status: "idle" | "saving" | "saved" | "error";
  lastSavedAt: number | null;
  message?: string;
}

export interface SettingsState extends SaveState {
  settings: Settings;
  /** Compatibility accessors kept in sync with `settings` for existing components. */
  defaultModel: string;
  autoInvoke: boolean;
  /** True once the server copy has been merged in. */
  synced: boolean;
  // Local UI state (not part of the settings document)
  theme: ThemeChoice;
  sidebarCollapsed: boolean;
  panelOpen: boolean;
  panelTab: PanelTab;
  panelWidth: number;
  onboardingDone: boolean;
  /** Agent mode for the chat input; sticky per session, seeded from capabilities.agentModeDefault. */
  agentMode: boolean;

  setSetting: (path: string, value: unknown) => void;
  setSettings: (patch: Partial<Settings>) => void;
  resetSection: (section: SettingsSection) => Promise<void>;
  resetAll: () => Promise<void>;
  applyServer: (settings: Partial<Settings>) => void;
  flushSave: () => Promise<void>;
  toggleAgentMode: (value?: boolean) => void;
  setTheme: (theme: ThemeChoice) => void;
  setAutoInvoke: (value: boolean) => void;
  setDefaultModel: (model: string) => void;
  toggleSidebar: (value?: boolean) => void;
  setPanel: (patch: { open?: boolean; tab?: PanelTab; width?: number }) => void;
  togglePanel: (tab?: PanelTab) => void;
  setOnboardingDone: (value: boolean) => void;
}

const STORAGE_KEY = "codepilot-settings";
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let pending: Partial<Settings> = {};
let inflight: Promise<void> | null = null;

async function patchServer(patch: Partial<Settings>) {
  const res = await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
  const data = (await res.json().catch(() => ({}))) as { settings?: Settings; message?: string };
  if (!res.ok) throw new Error(data.message ?? "Could not save settings");
  return data.settings;
}

function scheduleSave(set: (partial: Partial<SettingsState>) => void, get: () => SettingsState) {
  if (saveTimer) clearTimeout(saveTimer);
  set({ status: "saving" });
  saveTimer = setTimeout(async () => {
    const patch = pending;
    pending = {};
    try {
      inflight = patchServer(patch).then((server) => {
        if (server) {
          // Server-normalised values win for the keys we just saved.
          const current = get().settings;
          const merged = JSON.parse(JSON.stringify(current)) as Settings;
          for (const section of Object.keys(patch) as SettingsSection[]) {
            if (server[section]) (merged as unknown as Record<string, unknown>)[section] = server[section];
          }
          set({ settings: merged, ...compat(merged), status: "saved", lastSavedAt: Date.now(), message: undefined });
        } else set({ status: "saved", lastSavedAt: Date.now() });
        inflight = null;
      });
      await inflight;
    } catch (err) {
      set({ status: "error", message: err instanceof Error ? err.message : "Could not save settings" });
      inflight = null;
    }
  }, 300);
}

/** Fields mirrored from the nested document for components that predate it. */
function compat(settings: Settings) {
  return { defaultModel: settings.modelDefaults.chatModel, autoInvoke: settings.capabilities.skillAutoInvoke };
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      settings: DEFAULT_SETTINGS,
      ...compat(DEFAULT_SETTINGS),
      status: "idle",
      lastSavedAt: null,
      synced: false,
      theme: "system",
      sidebarCollapsed: false,
      panelOpen: false,
      panelTab: "artifacts",
      panelWidth: 360,
      onboardingDone: false,
      agentMode: false,

      setSetting: (path, value) => {
        const next = setDeep(get().settings, path, value);
        set({ settings: next, ...compat(next) });
        const section = path.split(".")[0] as SettingsSection;
        pending = { ...pending, [section]: next[section] } as Partial<Settings>;
        scheduleSave(set, get);
        if (path === "appearance.theme") set({ theme: value as ThemeChoice });
      },

      setSettings: (patch) => {
        const next = { ...get().settings, ...patch } as Settings;
        set({ settings: next, ...compat(next) });
        pending = { ...pending, ...patch };
        scheduleSave(set, get);
      },

      resetSection: async (section) => {
        const next = { ...get().settings, [section]: DEFAULT_SETTINGS[section] } as Settings;
        set({ settings: next, ...compat(next) });
        delete pending[section];
        set({ status: "saving" });
        try {
          await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reset: [section] }) });
          set({ status: "saved", lastSavedAt: Date.now() });
        } catch (err) {
          set({ status: "error", message: err instanceof Error ? err.message : "Could not reset" });
        }
        if (section === "appearance") set({ theme: DEFAULT_SETTINGS.appearance.theme });
      },

      resetAll: async () => {
        set({ settings: DEFAULT_SETTINGS, ...compat(DEFAULT_SETTINGS), theme: DEFAULT_SETTINGS.appearance.theme });
        pending = {};
        if (saveTimer) clearTimeout(saveTimer);
        set({ status: "saving" });
        try {
          await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reset: Object.keys(DEFAULT_SETTINGS) }) });
          set({ status: "saved", lastSavedAt: Date.now() });
        } catch (err) {
          set({ status: "error", message: err instanceof Error ? err.message : "Could not reset" });
        }
      },

      applyServer: (server) => {
        if (!server || typeof server !== "object") {
          set({ synced: true });
          return;
        }
        const current = get().settings;
        const merged = JSON.parse(JSON.stringify(current)) as Settings;
        for (const section of Object.keys(DEFAULT_SETTINGS) as SettingsSection[]) {
          const value = server[section];
          // Server wins for server-scoped sections; the browser copy wins for UI sections unless it was never set.
          if (value && typeof value === "object" && (SERVER_SECTIONS.includes(section) || !get().synced && JSON.stringify(current[section]) === JSON.stringify(DEFAULT_SETTINGS[section]))) {
            (merged as unknown as Record<string, unknown>)[section] = value;
          }
        }
        set({ settings: merged, ...compat(merged), synced: true, theme: merged.appearance.theme, agentMode: get().agentMode || merged.capabilities.agentModeDefault });
      },

      flushSave: async () => {
        if (saveTimer) {
          clearTimeout(saveTimer);
          saveTimer = null;
          const patch = pending;
          pending = {};
          if (Object.keys(patch).length) {
            try {
              await patchServer(patch);
              set({ status: "saved", lastSavedAt: Date.now() });
            } catch (err) {
              set({ status: "error", message: err instanceof Error ? err.message : "Could not save settings" });
            }
          }
        }
        if (inflight) await inflight;
      },

      toggleAgentMode: (value) => set((s) => ({ agentMode: value ?? !s.agentMode })),
      setDefaultModel: (model: string) => get().setSetting("modelDefaults.chatModel", model),
      setTheme: (theme) => {
        set({ theme });
        get().setSetting("appearance.theme", theme);
      },
      setAutoInvoke: (skillAutoInvoke) => get().setSetting("capabilities.skillAutoInvoke", skillAutoInvoke),
      toggleSidebar: (value) => set((s) => ({ sidebarCollapsed: value ?? !s.sidebarCollapsed })),
      setPanel: (patch) =>
        set((s) => ({ ...s, ...(patch.open !== undefined ? { panelOpen: patch.open } : {}), ...(patch.tab !== undefined ? { panelTab: patch.tab } : {}), ...(patch.width !== undefined ? { panelWidth: Math.min(720, Math.max(300, patch.width)) } : {}) })),
      togglePanel: (tab) =>
        set((s) => {
          if (tab === undefined) return { panelOpen: !s.panelOpen };
          if (s.panelOpen && s.panelTab === tab) return { panelOpen: false };
          return { panelOpen: true, panelTab: tab };
        }),
      setOnboardingDone: (onboardingDone) => set({ onboardingDone }),
    }),
    {
      name: STORAGE_KEY,
      skipHydration: true,
      partialize: (s) => ({ settings: s.settings, theme: s.theme, sidebarCollapsed: s.sidebarCollapsed, panelOpen: s.panelOpen, panelTab: s.panelTab, panelWidth: s.panelWidth, onboardingDone: s.onboardingDone }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        // A stored document from an older version is filled up with new keys section by section.
        const stored = (p.settings ?? {}) as Partial<Settings>;
        const settings = Object.fromEntries((Object.keys(DEFAULT_SETTINGS) as SettingsSection[]).map((section) => [section, { ...DEFAULT_SETTINGS[section], ...(stored[section] ?? {}) }])) as unknown as Settings;
        return { ...current, ...p, settings, ...compat(settings), synced: false, status: "idle" };
      },
      storage: createJSONStorage(() => localStorage),
    },
  ),
);

/** Convenience selectors. */
export const selectSettings = (s: SettingsState) => s.settings;

/** Section description for the settings sidebar and reset buttons. */
export const SECTION_META: Record<SettingsSection, { label: string; description: string }> = {
  appearance: { label: "Appearance", description: "Theme, typography, layout and motion." },
  capabilities: { label: "Capabilities", description: "Skills, agent, browser, code execution, workspace." },
  notifications: { label: "Notifications", description: "Toasts, sound, desktop alerts, do not disturb." },
  privacy: { label: "Privacy", description: "Retention, local analytics, export and deletion." },
  modelDefaults: { label: "Model Defaults", description: "Chat, agent and classifier models, sampling, context." },
  agent: { label: "Agent", description: "Step limit, tool permissions, code execution." },
  advanced: { label: "Advanced", description: "API endpoint, rate limit, cache, experimental features." },
};

export type { Settings };
