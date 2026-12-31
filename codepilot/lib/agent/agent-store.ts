"use client";

/**
 * Agent client state: the pending tool confirmation (modal) and helpers to
 * answer it. Run progress itself lives on the chat message (`message.agent`),
 * updated by the stream handler in lib/agent/stream.ts.
 */
import { create } from "zustand";
import { fetchJson } from "@/lib/client/api";

export interface PendingConfirmation {
  callId: string;
  tool: string;
  args: Record<string, unknown>;
  reason?: string;
  timeoutMs: number;
  askedAt: number;
}

interface AgentState {
  confirmation: PendingConfirmation | null;
  resolving: boolean;
  ask: (c: PendingConfirmation) => void;
  clear: () => void;
  /** Answer the pending confirmation. `always` persists the tool as "allow" in the agent settings. */
  resolve: (decision: "allow" | "reject", always?: boolean) => Promise<void>;
}

export const useAgentStore = create<AgentState>((set, get) => ({
  confirmation: null,
  resolving: false,
  ask: (confirmation) => set({ confirmation, resolving: false }),
  clear: () => set({ confirmation: null, resolving: false }),
  resolve: async (decision, always = false) => {
    const current = get().confirmation;
    if (!current || get().resolving) return;
    set({ resolving: true });
    try {
      await fetchJson("/api/agent/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callId: current.callId, decision, always }) });
      if (always && decision === "allow") {
        // Keep the local copy in sync with the server (it persisted the permission).
        const { useSettingsStore } = await import("@/lib/settings/store");
        useSettingsStore.getState().setSetting(`agent.toolPermissions.${current.tool}`, "allow");
      }
    } catch {
      /* the run has moved on (timeout or disconnect); nothing to answer */
    } finally {
      set({ confirmation: null, resolving: false });
    }
  },
}));

/** Human label + icon hint for a tool, used by the confirmation modal and step cards. */
export const TOOL_LABELS: Record<string, string> = {
  list_skills: "List skills",
  get_skill: "Read skill",
  create_skill: "Create skill",
  update_skill: "Update skill",
  delete_skill: "Delete skill",
  toggle_skill: "Toggle skill",
  invoke_skill: "Activate skill",
  inspect_skill_package: "Inspect skill package",
  install_skill: "Install skill package",
  browser_open: "Open in browser",
  browser_navigate: "Navigate",
  browser_back: "Back",
  browser_forward: "Forward",
  browser_reload: "Reload",
  browser_screenshot: "Screenshot",
  browser_fetch: "Fetch page",
  browser_extract: "Extract page",
  browser_close: "Close browser",
  project_create: "Create project",
  file_write: "Write file",
  file_read: "Read file",
  file_list: "List files",
  file_delete: "Delete file",
  file_rename: "Rename file",
  project_preview: "Preview project",
  project_export: "Export ZIP",
  project_deploy_info: "Deploy info",
  get_current_time: "Current time",
  search_conversations: "Search chats",
  list_models: "List models",
  get_rate_limit_status: "Rate limit",
  run_javascript: "Run JavaScript",
};
