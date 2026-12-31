"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, Bot, Check, Files, FolderTree, Globe, Pencil, X } from "lucide-react";
import { ModelSelector } from "@/components/model/ModelSelector";
import { SidebarExpandButton } from "@/components/layout/SidebarExpandButton";
import { useChatStore } from "@/lib/client/chat-store";
import { useSettingsStore } from "@/lib/client/settings-store";
import { Button } from "@/components/ui/button";
import { useBrowserStore } from "@/lib/browser/browser-store";
import { useWorkspaceStore } from "@/lib/workspace/store";
import { cn } from "@/lib/utils";

export function ChatHeader() {
  const title = useChatStore((s) => s.title);
  const conversationId = useChatStore((s) => s.conversationId);
  const rename = useChatStore((s) => s.renameConversation);
  const model = useSettingsStore((s) => s.defaultModel);
  const setModel = useSettingsStore((s) => s.setDefaultModel);
  const togglePanel = useSettingsStore((s) => s.togglePanel);
  const panelOpen = useSettingsStore((s) => s.panelOpen);
  const panelTab = useSettingsStore((s) => s.panelTab);
  const agentMode = useSettingsStore((s) => s.agentMode);
  const browserOpen = useBrowserStore((s) => s.isOpen);
  const workspaceOpen = useWorkspaceStore((s) => s.open);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = async () => {
    const next = draft.trim();
    setEditing(false);
    if (conversationId && next && next !== title) await rename(conversationId, next);
  };

  // Remember the model per conversation: the choice is stored on the conversation row as well as locally.
  const changeModel = (next: string) => {
    setModel(next);
    if (conversationId) {
      void fetch(`/api/conversations/${conversationId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: next }) });
    }
  };

  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-3 md:px-4">
      <SidebarExpandButton />
      {editing ? (
        <form
          className="flex min-w-0 flex-1 items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            void commit();
          }}
        >
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setDraft(title);
                setEditing(false);
              }
            }}
            maxLength={120}
            aria-label="Chat title"
            className="h-8 min-w-0 flex-1 rounded-[6px] border border-line bg-surface px-2 text-[15px] font-medium text-ink focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
          <Button variant="ghost" size="icon-sm" type="submit" aria-label="Save title">
            <Check className="h-4 w-4" strokeWidth={1.5} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Cancel"
            onClick={() => {
              setDraft(title);
              setEditing(false);
            }}
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </Button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => {
            if (!conversationId) return;
            setDraft(title);
            setEditing(true);
          }}
          disabled={!conversationId}
          title={conversationId ? "Rename chat" : undefined}
          className={`group flex min-w-0 items-center gap-1.5 rounded-[6px] px-2 py-1 text-left text-[15px] font-medium text-ink ${conversationId ? "hover:bg-surface-subtle" : "cursor-default"}`}
        >
          <span className="truncate">{title}</span>
          {conversationId && <Pencil className="h-3.5 w-3.5 shrink-0 text-ink-muted opacity-0 transition-opacity duration-150 group-hover:opacity-100" strokeWidth={1.5} />}
        </button>
      )}
      {agentMode && (
        <span className="inline-flex h-6 items-center gap-1 rounded-[6px] border border-accent/30 bg-accent-soft px-2 text-[12px] font-medium text-accent" data-testid="agent-mode-badge">
          <Bot className="h-3.5 w-3.5" strokeWidth={1.5} /> Agent Mode
        </span>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => (browserOpen ? useBrowserStore.getState().close() : useBrowserStore.getState().setMode("side"))}
          aria-label="Toggle the in-app browser"
          aria-pressed={browserOpen}
          title="In-app browser"
          className={cn("inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink", browserOpen && "bg-surface-subtle text-ink")}
        >
          <Globe className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={() => (workspaceOpen ? useWorkspaceStore.getState().close() : useWorkspaceStore.getState().openPanel("files"))}
          aria-label="Toggle the project workspace"
          aria-pressed={workspaceOpen}
          title="Project workspace"
          className={cn("inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink", workspaceOpen && "bg-surface-subtle text-ink")}
        >
          <FolderTree className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={() => togglePanel("artifacts")}
          aria-label="Toggle artifacts panel"
          aria-pressed={panelOpen && panelTab === "artifacts"}
          title="Artifacts (Cmd/Ctrl+Shift+A)"
          className={cn("inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink", panelOpen && panelTab === "artifacts" && "bg-surface-subtle text-ink")}
        >
          <Files className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={() => togglePanel("context")}
          aria-label="Toggle memory panel"
          aria-pressed={panelOpen && panelTab === "context"}
          title="Memory (Cmd/Ctrl+Shift+M)"
          className={cn("inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink", panelOpen && panelTab === "context" && "bg-surface-subtle text-ink")}
        >
          <Activity className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <ModelSelector value={model} onChange={changeModel} />
      </div>
    </header>
  );
}
