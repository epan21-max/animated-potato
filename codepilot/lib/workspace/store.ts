"use client";

/**
 * Workspace panel state (website builder): project + files of the current
 * conversation, selected file, active tab, and a revision counter the preview
 * iframe keys on so it reloads after every write.
 */
import { create } from "zustand";
import { fetchJson } from "@/lib/client/api";

export interface WorkspaceFileMeta {
  path: string;
  language: string;
  size: number;
  updatedAt: string;
}

interface WorkspaceState {
  conversationId: string | null;
  open: boolean;
  tab: "files" | "preview" | "export";
  project: { id: string; name: string; template: string; description: string | null } | null;
  files: WorkspaceFileMeta[];
  selected: string | null;
  content: string | null;
  revision: number;
  loading: boolean;
  saving: boolean;
  error: string | null;

  load: (conversationId: string, opts?: { force?: boolean }) => Promise<void>;
  openPanel: (tab?: "files" | "preview" | "export", path?: string) => void;
  close: () => void;
  setTab: (tab: "files" | "preview" | "export") => void;
  select: (path: string) => Promise<void>;
  save: (path: string, content: string) => Promise<void>;
  refreshPreview: () => void;
  reset: () => void;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  conversationId: null,
  open: false,
  tab: "files",
  project: null,
  files: [],
  selected: null,
  content: null,
  revision: 0,
  loading: false,
  saving: false,
  error: null,

  load: async (conversationId, opts = {}) => {
    if (!conversationId) return;
    if (!opts.force && get().conversationId === conversationId && get().files.length) return;
    set({ conversationId, loading: true, error: null });
    try {
      const data = await fetchJson<{ project: WorkspaceState["project"]; files: WorkspaceFileMeta[] }>(`/api/workspace/${encodeURIComponent(conversationId)}`);
      if (get().conversationId !== conversationId) return;
      const selected = get().selected && data.files.some((f) => f.path === get().selected) ? get().selected : data.files[0]?.path ?? null;
      set({ project: data.project, files: data.files, selected, loading: false, revision: get().revision + 1 });
      if (selected && selected !== get().selected) void get().select(selected);
    } catch (err) {
      set({ loading: false, error: err instanceof Error ? err.message : "Could not load the workspace." });
    }
  },

  openPanel: (tab = "files", path) => {
    set((s) => ({ open: true, tab, ...(path ? { selected: path } : {}) }));
    if (path) void get().select(path);
  },
  close: () => set({ open: false }),
  setTab: (tab) => set({ tab, open: true }),

  select: async (path) => {
    set({ selected: path, content: null });
    const conversationId = get().conversationId;
    if (!conversationId) return;
    try {
      const data = await fetchJson<{ file: { path: string; content: string } }>(`/api/workspace/${encodeURIComponent(conversationId)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read", path }) });
      if (get().selected === path) set({ content: data.file.content });
    } catch (err) {
      set({ error: err instanceof Error ? err.message : "Could not read the file." });
    }
  },

  save: async (path, content) => {
    const conversationId = get().conversationId;
    if (!conversationId) return;
    set({ saving: true, error: null });
    try {
      await fetchJson(`/api/workspace/${encodeURIComponent(conversationId)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "write", path, content }) });
      await get().load(conversationId, { force: true });
      set({ content, revision: get().revision + 1, saving: false });
    } catch (err) {
      set({ saving: false, error: err instanceof Error ? err.message : "Could not save the file." });
      throw err;
    }
  },

  refreshPreview: () => set((s) => ({ revision: s.revision + 1 })),
  reset: () => set({ conversationId: null, project: null, files: [], selected: null, content: null, open: false, error: null }),
}));
