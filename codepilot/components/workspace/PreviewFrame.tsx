"use client";

import { ExternalLink, Play, RefreshCw, SquareTerminal } from "lucide-react";
import { useChatStore } from "@/lib/client/chat-store";
import { useWorkspaceStore } from "@/lib/workspace/store";

/** Live preview of the project's entry page in a sandboxed iframe; reloads after every save. */
export function PreviewFrame() {
  const conversationId = useChatStore((s) => s.conversationId);
  const files = useWorkspaceStore((s) => s.files);
  const revision = useWorkspaceStore((s) => s.revision);
  const refresh = useWorkspaceStore((s) => s.refreshPreview);
  const entry = files.find((f) => f.path === "index.html")?.path ?? files.find((f) => f.language === "html")?.path ?? null;
  const src = conversationId && entry ? `/api/preview/${encodeURIComponent(conversationId)}/${entry.split("/").map(encodeURIComponent).join("/")}` : null;

  if (!src) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <Play className="h-8 w-8 text-ink-muted" strokeWidth={1} />
        <p className="font-serif text-[20px] text-ink">Nothing to preview</p>
        <p className="max-w-[34ch] text-[13.5px] leading-relaxed text-ink-muted">Write an HTML file to the project and it renders here. The preview reloads on every save.</p>
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-2 text-[12px] text-ink-muted">
        <span className="min-w-0 flex-1 truncate font-mono">{entry}</span>
        <button type="button" onClick={refresh} className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-surface-subtle hover:text-ink" aria-label="Refresh preview" title="Refresh"><RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} /></button>
        <a href={src} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-surface-subtle hover:text-ink" aria-label="Open preview in a new tab" title="Open in new tab"><ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} /></a>
      </div>
      <iframe key={`${src}-${revision}`} title="Project preview" src={src} sandbox="allow-scripts allow-forms allow-popups allow-modals" className="min-h-0 flex-1 border-0 bg-white" data-testid="preview-frame" />
      <p className="flex shrink-0 items-center gap-1 border-t border-line px-2 py-1 text-[11.5px] text-ink-muted"><SquareTerminal className="h-3 w-3" strokeWidth={1.5} /> Sandboxed preview · reloads on save</p>
    </div>
  );
}

