"use client";

/**
 * In-app browser state (Zustand). The panel persists across chat messages of a
 * conversation; the agent drives it through actions applied by the stream
 * handler, the user through the URL bar and the toolbar.
 */
import { create } from "zustand";
import type { AgentAction } from "@/lib/agent/types";

export type BrowserMode = "side" | "modal" | "split";

export function isSameOriginUrl(raw: string): boolean {
  try {
    const url = new URL(raw, window.location.origin);
    return url.origin === window.location.origin || !/^https?:/i.test(raw);
  } catch {
    return true;
  }
}

interface BrowserState {
  isOpen: boolean;
  mode: BrowserMode;
  url: string;
  /** URL bar text (editable, committed with Enter). */
  input: string;
  title: string | null;
  history: string[];
  index: number;
  loading: boolean;
  /** Set when the site refuses embedding; the panel shows an "Open in new tab" fallback. */
  blocked: { url: string; reason?: string } | null;
  /** Incremented to force the iframe to reload. */
  reloadToken: number;

  open: (url: string, mode?: BrowserMode, opts?: { embeddable?: boolean; reason?: string; title?: string }) => void;
  navigate: (url: string) => Promise<void>;
  back: () => void;
  forward: () => void;
  reload: () => void;
  close: () => void;
  setMode: (mode: BrowserMode) => void;
  setInput: (input: string) => void;
  applyAction: (action: AgentAction) => void;
  markLoaded: () => void;
}

function pushHistory(history: string[], index: number, url: string): { history: string[]; index: number } {
  if (history[index] === url) return { history, index };
  const next = [...history.slice(0, index + 1), url].slice(-50);
  return { history: next, index: next.length - 1 };
}

export const useBrowserStore = create<BrowserState>((set, get) => ({
  isOpen: false,
  mode: "side",
  url: "",
  input: "",
  title: null,
  history: [],
  index: -1,
  loading: false,
  blocked: null,
  reloadToken: 0,

  open: (url, mode = "side", opts = {}) => {
    const { history, index } = pushHistory(get().history, get().index, url);
    set({
      isOpen: true,
      mode,
      url,
      input: url,
      title: opts.title ?? null,
      history,
      index,
      loading: opts.embeddable !== false,
      blocked: opts.embeddable === false ? { url, reason: opts.reason } : null,
      reloadToken: get().reloadToken + 1,
    });
  },

  navigate: async (url) => {
    const target = url.startsWith("http://") || url.startsWith("https://") ? url : `https://${url}`;
    if (isSameOriginUrl(target)) {
      set({ input: target, blocked: { url: target, reason: "CodePilot's own pages cannot be opened inside the in-app browser." }, loading: false });
      return;
    }
    const { history, index } = pushHistory(get().history, get().index, target);
    set({ url: target, input: target, history, index, loading: true, blocked: null, reloadToken: get().reloadToken + 1, title: null });
    try {
      const res = await fetch(`/api/browser/check?url=${encodeURIComponent(target)}`, { cache: "no-store" });
      if (!res.ok) return;
      const check = (await res.json()) as { embeddable: boolean | null; reason?: string };
      if (get().url !== target) return;
      if (check.embeddable === false) set({ blocked: { url: target, reason: check.reason }, loading: false });
    } catch {
      /* unknown: the iframe load timeout decides */
    }
  },

  back: () => {
    const { history, index } = get();
    if (index <= 0) return;
    const url = history[index - 1];
    set({ url, input: url, index: index - 1, loading: true, blocked: null, reloadToken: get().reloadToken + 1, title: null });
  },

  forward: () => {
    const { history, index } = get();
    if (index >= history.length - 1) return;
    const url = history[index + 1];
    set({ url, input: url, index: index + 1, loading: true, blocked: null, reloadToken: get().reloadToken + 1, title: null });
  },

  reload: () => set((s) => ({ reloadToken: s.reloadToken + 1, loading: !s.blocked })),
  close: () => set({ isOpen: false }),
  setMode: (mode) => set({ mode, isOpen: true }),
  setInput: (input) => set({ input }),
  markLoaded: () => set({ loading: false }),

  applyAction: (action) => {
    switch (action.type) {
      case "browser_open":
        get().open(action.url, action.mode, { embeddable: action.embeddable, reason: action.reason, title: action.title });
        break;
      case "browser_navigate":
        get().open(action.url, get().mode, { embeddable: action.embeddable, reason: action.reason });
        break;
      case "browser_back":
        get().back();
        break;
      case "browser_forward":
        get().forward();
        break;
      case "browser_reload":
        get().reload();
        break;
      case "browser_close":
        get().close();
        break;
      default:
        break;
    }
  },
}));
