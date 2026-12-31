"use client";

import { create } from "zustand";
import { toast } from "sonner";
import type { ArtifactRecord, ArtifactRef, ChatFileRecord, SkillRecord, StreamEvent } from "@/lib/ai/protocol";
import { createRateLimiter, type RateLimitStatus } from "@/lib/ai/rateLimiter";
import { parseSlashCommands } from "@/lib/skills/parser";
import { readSseEvents } from "./sse";
import { useSettingsStore } from "./settings-store";
import { fetchJson, uploadChatFile, UploadError } from "./api";
import { countTokens } from "@/lib/tokens/counter";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  skills?: string[];
  model?: string;
  createdAt?: string;
  streaming?: boolean;
  error?: string;
  failed?: boolean;
  edited?: boolean;
  hidden?: boolean;
  files?: ChatFileRecord[];
  inputTokens?: number | null;
  outputTokens?: number | null;
  toolCalls?: { id: string; name: string; arguments: string; result: string }[];
  artifacts?: ArtifactRef[];
}

export interface ConversationSummary {
  id: string;
  title: string;
  model: string;
  pinned: boolean;
  summarized: boolean;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PendingAttachment {
  /** Client-side id while uploading; the server id once uploaded. */
  localId: string;
  file?: ChatFileRecord;
  name: string;
  size: number;
  kind: ChatFileRecord["kind"];
  progress: number;
  error?: string;
  previewUrl?: string;
}

export interface SendOptions {
  fileIds?: string[];
  imagesAsText?: boolean;
  /** Answer the existing last user turn again (no new user message is created). */
  regenerate?: boolean;
}

let tempId = 0;
const temp = (role: ChatMessage["role"]) => `${role}-temp-${++tempId}`;

interface ChatState {
  conversations: ConversationSummary[];
  conversationId: string | null;
  title: string;
  messages: ChatMessage[];
  skills: SkillRecord[];
  skillsLoaded: boolean;
  isSending: boolean;
  isStreaming: boolean;
  streamModel: string | null;
  rateLimit: RateLimitStatus;
  abort: (() => void) | null;
  loaded: boolean;
  online: boolean;
  /** Text another component (command palette, empty state) wants typed into the chat input. */
  pendingInsert: string | null;
  attachments: PendingAttachment[];
  artifacts: ArtifactRecord[];
  artifactsLoaded: boolean;
  summaryText: string | null;
  summarized: boolean;

  requestInsert: (text: string) => void;
  consumeInsert: () => void;

  init: () => Promise<void>;
  refreshConversations: () => Promise<void>;
  loadSkills: () => Promise<void>;
  loadArtifacts: (conversationId?: string | null) => Promise<void>;
  openConversation: (id: string, opts?: { force?: boolean }) => Promise<void>;
  newChat: () => void;
  sendMessage: (text: string, opts?: SendOptions) => Promise<void>;
  retryMessage: (id: string) => Promise<void>;
  regenerate: (assistantMessageId: string) => Promise<void>;
  editMessage: (messageId: string, content: string) => Promise<void>;
  deleteMessage: (messageId: string) => Promise<void>;
  stop: () => void;
  renameConversation: (id: string, title: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  pinConversation: (id: string, pinned: boolean) => Promise<void>;
  importConversation: (file: File) => Promise<string | null>;

  uploadAttachments: (files: File[]) => Promise<void>;
  removeAttachment: (localId: string) => void;
  clearAttachments: () => void;
  saveArtifactFromMessage: (messageId: string) => Promise<void>;
  summarize: () => Promise<void>;
}

const clientLimiter = createRateLimiter();
const EMPTY_LIMIT: RateLimitStatus = { count: 0, limit: 50, remaining: 50, retryAfterMs: 0, resetAt: null };

/** Coalesce stream deltas into one state update per animation frame. */
function createFlusher(update: (text: string) => void) {
  let buffer = "";
  let frame = 0;
  return {
    push(delta: string) {
      buffer += delta;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const next = buffer;
        buffer = "";
        update(next);
      });
    },
    flush() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (buffer) {
        const next = buffer;
        buffer = "";
        update(next);
      }
    },
  };
}

function fileKindFromName(name: string): ChatFileRecord["kind"] | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return "image";
  if (["mp3", "wav", "ogg", "m4a"].includes(ext)) return "audio";
  if (ext === "pdf") return "pdf";
  if (ext === "zip") return "zip";
  if (["mp4", "webm"].includes(ext)) return "video";
  if (["txt", "log", "csv", "tsv"].includes(ext)) return "text";
  if (["ts", "tsx", "js", "jsx", "py", "go", "rs", "java", "c", "cpp", "h", "cs", "rb", "php", "swift", "kt", "sh", "sql", "html", "css", "json", "yaml", "yml", "toml", "xml", "md", "svg", "vue", "svelte", "dart", "lua"].includes(ext)) return "code";
  return null;
}

export const useChatStore = create<ChatState>((set, get) => ({
  conversations: [],
  conversationId: null,
  title: "New chat",
  messages: [],
  skills: [],
  skillsLoaded: false,
  isSending: false,
  isStreaming: false,
  streamModel: null,
  rateLimit: EMPTY_LIMIT,
  abort: null,
  loaded: false,
  // Node 24 exposes a global `navigator` without `onLine` during prerender; only trust a real boolean.
  online: typeof navigator === "undefined" || typeof navigator.onLine !== "boolean" ? true : navigator.onLine,
  pendingInsert: null,
  attachments: [],
  artifacts: [],
  artifactsLoaded: false,
  summaryText: null,
  summarized: false,

  requestInsert: (text) => set({ pendingInsert: text }),
  consumeInsert: () => set({ pendingInsert: null }),

  init: async () => {
    if (get().loaded) return;
    set({ loaded: true });
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => set({ online: true }));
      window.addEventListener("offline", () => set({ online: false }));
    }
    await Promise.all([get().refreshConversations(), get().loadSkills()]);
  },

  refreshConversations: async () => {
    try {
      const data = await fetchJson<{ conversations: ConversationSummary[] }>("/api/conversations");
      set({ conversations: data.conversations });
    } catch (err) {
      console.error("Could not load conversations", err);
    }
  },

  loadSkills: async () => {
    try {
      const data = await fetchJson<{ skills: SkillRecord[] }>("/api/skills");
      set({ skills: data.skills, skillsLoaded: true });
    } catch (err) {
      console.error("Could not load skills", err);
    }
  },

  loadArtifacts: async (conversationId) => {
    const id = conversationId ?? get().conversationId;
    if (!id) {
      set({ artifacts: [], artifactsLoaded: true });
      return;
    }
    try {
      const data = await fetchJson<{ artifacts: ArtifactRecord[] }>(`/api/artifacts?conversationId=${encodeURIComponent(id)}`);
      if (get().conversationId === id || conversationId) set({ artifacts: data.artifacts, artifactsLoaded: true });
    } catch (err) {
      // Fetches aborted by navigation surface as TypeError("Failed to fetch"); only report real failures.
      if (get().conversationId === id && !(err instanceof TypeError)) console.error("Could not load artifacts", err);
    }
  },

  openConversation: async (id, opts) => {
    if (get().isStreaming || get().isSending) get().stop();
    if (!opts?.force && get().conversationId === id && get().messages.length > 0) return;
    set({ conversationId: id, messages: [], title: "New chat", summaryText: null, summarized: false });
    void get().loadArtifacts(id);
    try {
      const data = await fetchJson<{ conversation: { title: string; model: string; summaryText?: string | null; summarized?: boolean }; messages: ChatMessage[] }>(`/api/conversations/${id}`);
      if (get().conversationId !== id) return;
      const { setDefaultModel } = useSettingsStore.getState();
      set({ messages: data.messages, title: data.conversation.title, summaryText: data.conversation.summaryText ?? null, summarized: Boolean(data.conversation.summarized) });
      setDefaultModel(data.conversation.model);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open the conversation.");
      set({ conversationId: null });
    }
  },

  newChat: () => {
    if (get().isStreaming || get().isSending) get().stop();
    set({ conversationId: null, title: "New chat", messages: [], artifacts: [], artifactsLoaded: true, summaryText: null, summarized: false });
  },

  sendMessage: async (text, opts = {}) => {
    const state = get();
    if (state.isSending || state.isStreaming) return;
    const regenerate = opts.regenerate === true;
    const trimmed = text.trim();
    if (!regenerate && !trimmed && (opts.fileIds ?? []).length === 0) return;
    if (!get().online) {
      toast.error("You are offline. The message will be kept here until the connection is back.");
      return;
    }

    const { autoInvoke, defaultModel } = useSettingsStore.getState();
    const enabled = state.skills.filter((s) => s.enabled);
    const parsed = parseSlashCommands(trimmed, enabled);
    for (const name of parsed.unknown) toast.warning(`/${name} is not an installed skill.`);

    if (!clientLimiter.tryAcquire()) {
      const status = clientLimiter.peek();
      set({ rateLimit: status });
      toast.error(`Rate limit hit, retry in ${Math.ceil(status.retryAfterMs / 1000)}s`);
      return;
    }

    const fileIds = opts.fileIds ?? state.attachments.filter((a) => a.file && !a.error).map((a) => a.file!.id);

    const history = state.messages.filter((m) => !m.streaming && !m.failed && m.content.trim());
    let base = history;
    if (regenerate) {
      // Drop the assistant reply that follows the last user turn; the server drops its copy too.
      const lastUser = [...history].reverse().find((m) => m.role === "user");
      base = lastUser ? history.slice(0, history.indexOf(lastUser) + 1) : history;
    }

    const assistantId = temp("assistant");
    const pending: ChatMessage = { id: assistantId, role: "assistant", content: "", streaming: true, model: defaultModel };
    const outgoing: ChatMessage = { id: temp("user"), role: "user", content: trimmed, skills: parsed.skills.map((s) => s.name), files: state.attachments.filter((a) => a.file && fileIds.includes(a.file!.id)).map((a) => a.file!) };

    set({
      messages: [...(regenerate ? base : history.filter((m) => !m.failed)), ...(regenerate ? [] : [outgoing]), pending],
      isSending: true,
      isStreaming: true,
      streamModel: defaultModel,
      rateLimit: clientLimiter.peek(),
    });

    const controller = new AbortController();
    set({ abort: () => controller.abort() });
    let full = "";
    let userId = outgoing.id;
    let promptTokens: number | undefined;
    let outputTokens: number | undefined;
    let artifactRefs: ArtifactRef[] = [];
    // The placeholder id is swapped for the stored id on `done`; finish() must patch either.
    let assistantRealId: string | null = null;

    const flusher = createFlusher((chunk) => {
      full += chunk;
      set({ messages: get().messages.map((m) => (m.id === assistantId ? { ...m, content: full } : m)) });
    });

    const patch = (fn: (messages: ChatMessage[]) => ChatMessage[]) => set({ messages: fn(get().messages) });
    const finish = () => {
      flusher.flush();
      set({ isSending: false, isStreaming: false, streamModel: null, abort: null });
      patch((ms) => ms.map((m) => (m.id === assistantId || m.id === assistantRealId ? { ...m, streaming: false, inputTokens: promptTokens, outputTokens: outputTokens, artifacts: artifactRefs.length ? artifactRefs : undefined } : m)));
      void get().refreshConversations();
    };

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: state.conversationId,
          messages: regenerate ? base.map((m) => ({ role: m.role, content: m.content, id: m.id })) : [...history.map((m) => ({ role: m.role, content: m.content, id: m.id })), { role: "user", content: trimmed }],
          model: defaultModel,
          skills: parsed.skills.map((s) => s.name),
          autoInvoke,
          fileIds: regenerate ? [] : fileIds,
          mode: regenerate ? "regenerate" : "send",
          imagesAsText: opts.imagesAsText === true,
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string; retryAfter?: number; available?: string[] };
        if (res.status === 429) {
          const retryAfter = body.retryAfter ?? 1;
          set({ rateLimit: { ...EMPTY_LIMIT, count: 50, remaining: 0, retryAfterMs: retryAfter * 1000 } });
          toast.error(`Rate limit hit, retry in ${retryAfter}s`);
        } else if (res.status === 503) {
          toast.error("Server is busy, please try again in a moment.");
        } else if (res.status === 400 && body.error === "INVALID_MODEL") {
          toast.error(`"${defaultModel}" is not available. Switched back to the default model.`);
          useSettingsStore.getState().setDefaultModel("ryna/qwen3.8-flash");
        } else {
          toast.error(body.message ?? "The message could not be sent.");
        }
        // Nothing streamed: drop the empty assistant placeholder and keep the user turn with a retry action.
        patch((ms) =>
          ms
            .filter((m) => m.id !== assistantId)
            .map((m) => (m.id === outgoing.id && !regenerate ? { ...m, failed: true, error: body.message ?? "Could not reach the server." } : m)),
        );
        set({ isSending: false, isStreaming: false, streamModel: null, abort: null });
        return;
      }

      if (!res.body) throw new Error("The server returned an empty stream.");
      for await (const event of readSseEvents(res.body)) {
        if (controller.signal.aborted) break;
        if ("meta" in event) {
          userId = event.meta.userMessageId;
          promptTokens = event.meta.promptTokens;
          patch((ms) =>
            ms.map((m) =>
              m.id === outgoing.id
                ? { ...m, id: event.meta.userMessageId, skills: event.meta.skills.map((s) => s.name), files: event.meta.files }
                : m.id === assistantId
                  ? { ...m, model: event.meta.model }
                  : m,
            ),
          );
          // Regenerate: tag the existing user turn with its stored files.
          if (regenerate) patch((ms) => ms.map((m) => (m.id === userId ? { ...m, files: event.meta.files } : m)));
          set({ conversationId: event.meta.conversationId, title: event.meta.title, rateLimit: event.meta.rateLimit });
          void get().loadArtifacts(event.meta.conversationId);
          if (window.location.pathname !== `/chat/${event.meta.conversationId}`) {
            window.history.replaceState(null, "", `/chat/${event.meta.conversationId}`);
          }
        } else if ("delta" in event) {
          flusher.push(event.delta);
        } else if ("retry" in event) {
          toast.warning(`Rate limit hit, retrying in ${Math.ceil(event.retry.delayMs / 1000)}s (attempt ${event.retry.attempt} of 2)`);
        } else if ("tool" in event) {
          patch((ms) => {
            const current = ms.find((m) => m.id === assistantId);
            if (!current || event.tool.status !== "start") return ms;
            return ms.map((m) => (m.id === assistantId ? { ...m, toolCalls: [...(m.toolCalls ?? []), { id: `pending-${event.tool.name}`, name: event.tool.name, arguments: "", result: "" }] } : m));
          });
        } else if ("error" in event) {
          flusher.flush();
          patch((ms) => ms.map((m) => (m.id === assistantId ? { ...m, error: event.error } : m)));
          toast.error(event.error);
        } else if ("done" in event) {
          // `done` is checked before `artifacts` because it may carry an artifacts array too.
          if (event.messageId) {
            assistantRealId = event.messageId;
            patch((ms) => ms.map((m) => (m.id === assistantId ? { ...m, id: event.messageId!, artifacts: event.artifacts ?? m.artifacts } : m)));
          }
          if (event.tokens) {
            promptTokens = event.tokens.input;
            outputTokens = event.tokens.output;
          }
          if (event.artifacts) artifactRefs = event.artifacts;
        } else if ("artifacts" in event) {
          artifactRefs = event.artifacts ?? [];
          for (const a of artifactRefs) if (a.created) toast.success(`Artifact created: ${a.name}`, { description: `Saved to artifacts${a.path}` });
          void get().loadArtifacts();
        }
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        toast.error(err instanceof Error ? err.message : "Lost the connection to the server.");
        patch((ms) => ms.map((m) => (m.id === assistantId ? { ...m, error: "Lost the connection to the server." } : m)));
      }
    } finally {
      finish();
      if (!regenerate) set({ attachments: [] });
    }
  },

  retryMessage: async (id) => {
    const message = get().messages.find((m) => m.id === id);
    if (!message) return;
    const fileIds = (message.files ?? []).map((f) => f.id);
    set({ messages: get().messages.filter((m) => m.id !== id) });
    await get().sendMessage(message.content, { fileIds });
  },

  regenerate: async (assistantMessageId) => {
    const messages = get().messages;
    const index = messages.findIndex((m) => m.id === assistantMessageId);
    if (index === -1) return;
    const lastUser = [...messages.slice(0, index)].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    set({ messages: messages.slice(0, index) });
    await get().sendMessage(lastUser.content, { regenerate: true });
  },

  editMessage: async (messageId, content) => {
    const conversationId = get().conversationId;
    const message = get().messages.find((m) => m.id === messageId);
    if (!conversationId || !message) return;
    try {
      await fetchJson(`/api/conversations/${conversationId}/messages/${messageId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content }) });
      await get().openConversation(conversationId, { force: true });
      toast.message("Message edited. Earlier replies after it were removed.");
      await get().sendMessage(content, { regenerate: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not edit the message.");
    }
  },

  deleteMessage: async (messageId) => {
    const conversationId = get().conversationId;
    if (!conversationId) return;
    set({ messages: get().messages.filter((m) => m.id !== messageId) });
    try {
      await fetchJson(`/api/conversations/${conversationId}/messages/${messageId}`, { method: "DELETE" });
      void get().refreshConversations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the message.");
      void get().openConversation(conversationId, { force: true });
    }
  },

  stop: () => {
    get().abort?.();
    set({ abort: null });
  },

  renameConversation: async (id, title) => {
    const clean = title.trim();
    if (!clean) return;
    set((s) => ({ conversations: s.conversations.map((c) => (c.id === id ? { ...c, title: clean } : c)), title: s.conversationId === id ? clean : s.title }));
    try {
      await fetchJson(`/api/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: clean }) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not rename the conversation.");
    }
  },

  deleteConversation: async (id) => {
    if (get().isStreaming || get().isSending) get().stop();
    set((s) => ({ conversations: s.conversations.filter((c) => c.id !== id) }));
    if (get().conversationId === id) {
      set({ conversationId: null, messages: [], title: "New chat", artifacts: [], summaryText: null, summarized: false });
    }
    try {
      await fetchJson(`/api/conversations/${id}`, { method: "DELETE" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the conversation.");
      void get().refreshConversations();
    }
  },

  pinConversation: async (id, pinned) => {
    set((s) => ({ conversations: s.conversations.map((c) => (c.id === id ? { ...c, pinned } : c)) }));
    try {
      await fetchJson(`/api/conversations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pinned }) });
      void get().refreshConversations();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the pin.");
    }
  },

  importConversation: async (file) => {
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/conversations/import", { method: "POST", body: form });
    const data = (await res.json().catch(() => ({}))) as { conversationId?: string; messages?: number; message?: string };
    if (!res.ok || !data.conversationId) throw new Error(data.message ?? "Import failed.");
    await get().refreshConversations();
    toast.success(`Imported conversation with ${data.messages} message${data.messages === 1 ? "" : "s"}`);
    return data.conversationId;
  },

  uploadAttachments: async (files) => {
    const list = [...files].slice(0, 10 - get().attachments.length);
    if (list.length < files.length) toast.warning("At most 10 attachments per message.");
    const entries: PendingAttachment[] = list.map((file) => {
      const kind = fileKindFromName(file.name) ?? "text";
      return { localId: `local-${++tempId}`, name: file.name, size: file.size, kind, progress: 0, previewUrl: kind === "image" ? URL.createObjectURL(file) : undefined };
    });
    set({ attachments: [...get().attachments, ...entries] });
    await Promise.all(
      entries.map(async (entry, i) => {
        const file = list[i];
        const update = (patch: Partial<PendingAttachment>) => set({ attachments: get().attachments.map((a) => (a.localId === entry.localId ? { ...a, ...patch } : a)) });
        try {
          const result = await uploadChatFile(file, get().conversationId, (p) => update({ progress: p * 0.95 }));
          update({ file: result.file, progress: 1, kind: result.file.kind });
        } catch (err) {
          const message = err instanceof UploadError ? err.message : "Upload failed.";
          update({ error: message, progress: 0 });
          toast.error(message);
        }
      }),
    );
  },

  removeAttachment: (localId) => {
    const entry = get().attachments.find((a) => a.localId === localId);
    // Not sent yet: ask the server to drop the pending upload (it ignores files already attached to a message).
    if (entry?.file) void fetch(`/api/chat/upload?id=${entry.file.id}`, { method: "DELETE" }).catch(() => {});
    if (entry?.previewUrl) URL.revokeObjectURL(entry.previewUrl);
    set({ attachments: get().attachments.filter((a) => a.localId !== localId) });
  },

  clearAttachments: () => {
    for (const a of get().attachments) if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
    set({ attachments: [] });
  },

  saveArtifactFromMessage: async (messageId) => {
    const conversationId = get().conversationId;
    const message = get().messages.find((m) => m.id === messageId);
    if (!conversationId || !message) return;
    try {
      const data = await fetchJson<{ artifacts: ArtifactRecord[] }>(`/api/artifacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, messageId, content: message.content }),
      });
      await get().loadArtifacts();
      toast.success(data.artifacts.length === 1 ? `Artifact created: ${data.artifacts[0].name}` : `${data.artifacts.length} artifacts created`);
      useSettingsStore.getState().setPanel({ open: true, tab: "artifacts" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the artifact.");
    }
  },

  summarize: async () => {
    const conversationId = get().conversationId;
    if (!conversationId) return;
    const toastId = toast.loading("Summarizing the conversation");
    try {
      const result = await fetchJson<{ summaryText: string; hiddenCount: number }>(`/api/conversations/${conversationId}/summarize`, { method: "POST" });
      await get().openConversation(conversationId, { force: true });
      toast.success(`Summarized ${result.hiddenCount} earlier message${result.hiddenCount === 1 ? "" : "s"}`, { id: toastId });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not summarize.", { id: toastId });
    }
  },
}));

/** Estimated tokens for a block of text (used by the Context tab for live numbers). */
export function estimate(text: string) {
  return countTokens(text);
}
