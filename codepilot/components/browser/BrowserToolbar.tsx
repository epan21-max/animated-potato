"use client";

import { ExternalLink, Globe, Loader2, PanelRightClose, RotateCw } from "lucide-react";
import type { BrowserMode } from "@/lib/browser/browser-store";
import { cn } from "@/lib/utils";

interface Props {
  mode: BrowserMode;
  input: string;
  url: string;
  title: string | null;
  history: string[];
  index: number;
  loading: boolean;
  editing: boolean;
  draft: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onDraft: (value: string) => void;
  onStartEdit: () => void;
  onEndEdit: () => void;
  onCommit: () => void;
  onBack: () => void;
  onForward: () => void;
  onReload: () => void;
  onMode: (mode: BrowserMode) => void;
  onClose: () => void;
}

const MODES: { id: BrowserMode; label: string }[] = [{ id: "side", label: "Side" }, { id: "split", label: "Split" }, { id: "modal", label: "Modal" }];
const iconBtn = "inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-[14px] text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink disabled:pointer-events-none disabled:opacity-40";

/** Address bar, navigation buttons and the layout switcher of the in-app browser. */
export function BrowserToolbar({ mode, input, url, history, index, loading, editing, draft, inputRef, onDraft, onStartEdit, onEndEdit, onCommit, onBack, onForward, onReload, onMode, onClose }: Props) {
  return (
    <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line px-2" role="toolbar" aria-label="Browser controls">
      <button type="button" onClick={onBack} disabled={index <= 0} aria-label="Back" className={iconBtn}>←</button>
      <button type="button" onClick={onForward} disabled={index >= history.length - 1} aria-label="Forward" className={iconBtn}>→</button>
      <button type="button" onClick={onReload} aria-label="Reload" className={iconBtn}><RotateCw className="h-3.5 w-3.5" strokeWidth={1.5} /></button>
      <form
        className="flex min-w-0 flex-1 items-center"
        onSubmit={(e) => {
          e.preventDefault();
          onCommit();
        }}
      >
        <Globe className="mr-2 h-3.5 w-3.5 shrink-0 text-ink-muted" strokeWidth={1.5} />
        <input
          ref={inputRef}
          value={editing ? draft : input}
          onFocus={() => {
            onStartEdit();
            requestAnimationFrame(() => inputRef.current?.select());
          }}
          onBlur={onEndEdit}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              onEndEdit();
              e.currentTarget.blur();
            }
          }}
          placeholder="Enter a URL"
          aria-label="Address bar"
          spellCheck={false}
          className="h-7 w-full rounded-[6px] bg-surface-subtle px-2 font-mono text-[12.5px] text-ink placeholder:text-ink-muted/70 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
        />
        {loading && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-ink-muted" strokeWidth={1.5} />}
      </form>
      <div role="radiogroup" aria-label="Layout" className="hidden items-center rounded-button border border-line bg-surface p-0.5 sm:inline-flex">
        {MODES.map((m) => (
          <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} onClick={() => onMode(m.id)} className={cn("h-6 rounded-[5px] px-2 text-[12px] text-ink-muted hover:text-ink", mode === m.id && "bg-surface-subtle text-ink")}>
            {m.label}
          </button>
        ))}
      </div>
      <a href={url || undefined} target="_blank" rel="noopener noreferrer" aria-label="Open in a new tab" title="Open in new tab" className={cn(iconBtn, !url && "pointer-events-none opacity-50")}>
        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
      </a>
      <button type="button" onClick={onClose} aria-label="Close browser" title="Close browser" className={iconBtn}>
        <PanelRightClose className="h-3.5 w-3.5" strokeWidth={1.5} />
      </button>
    </div>
  );
}
