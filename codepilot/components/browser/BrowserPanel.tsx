"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, AlertTriangle } from "lucide-react";
import { useBrowserStore } from "@/lib/browser/browser-store";
import { BrowserToolbar } from "@/components/browser/BrowserToolbar";
import { BrowserEmptyState } from "@/components/browser/BrowserEmptyState";
import { cn } from "@/lib/utils";


/**
 * In-app browser. External pages load in a sandboxed iframe (allow-scripts +
 * allow-same-origin for the *remote* origin, never for CodePilot's own pages,
 * which the store refuses to open). Sites that send X-Frame-Options / CSP
 * frame-ancestors are detected from the server headers (or a 3s load timeout)
 * and replaced by an "Open in new tab" fallback.
 */
export function BrowserPanel() {
  const { isOpen, mode, url, input, title, history, index, loading, blocked, reloadToken } = useBrowserStore();
  const setInput = useBrowserStore((s) => s.setInput);
  const navigate = useBrowserStore((s) => s.navigate);
  const back = useBrowserStore((s) => s.back);
  const forward = useBrowserStore((s) => s.forward);
  const reload = useBrowserStore((s) => s.reload);
  const close = useBrowserStore((s) => s.close);
  const setMode = useBrowserStore((s) => s.setMode);
  const markLoaded = useBrowserStore((s) => s.markLoaded);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const timeoutRef = useRef<number | null>(null);
  const [timedOut, setTimedOut] = useState(false);

  // Load timeout: a frame that never fires onLoad within 3s is treated as blocked.
  useEffect(() => {
    if (!isOpen || !url || blocked) return;
    setTimedOut(false);
    timeoutRef.current = window.setTimeout(() => {
      if (useBrowserStore.getState().loading) setTimedOut(true);
    }, 3000);
    return () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    };
  }, [isOpen, url, reloadToken, blocked]);

  if (!isOpen) return null;

  const commit = () => {
    setEditing(false);
    const value = draft.trim();
    if (!value) return;
    void navigate(value);
  };

  const toolbar = (
    <BrowserToolbar
      mode={mode}
      input={input}
      url={url}
      title={title}
      history={history}
      index={index}
      loading={loading}
      editing={editing}
      draft={draft}
      inputRef={inputRef}
      onDraft={setDraft}
      onStartEdit={() => {
        setDraft(input);
        setEditing(true);
      }}
      onEndEdit={() => setEditing(false)}
      onCommit={commit}
      onBack={back}
      onForward={forward}
      onReload={reload}
      onMode={setMode}
      onClose={close}
    />
  );

  const body = blocked ? (
    <BlockedState url={blocked.url} reason={blocked.reason} />
  ) : url ? (
    <iframe
      key={`${url}-${reloadToken}`}
      title={title ?? url}
      src={url}
      sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
      referrerPolicy="no-referrer"
      onLoad={() => {
        if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
        if (useBrowserStore.getState().loading) markLoaded();
      }}
      className="h-full w-full border-0 bg-surface"
    />
  ) : (
    <BrowserEmptyState />
  );

  if (mode === "modal") {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-6" role="dialog" aria-label="Browser" onClick={close}>
        <div className="flex h-[80vh] w-[80vw] max-w-[1400px] flex-col overflow-hidden rounded-modal border border-line bg-canvas shadow-modal" onClick={(e) => e.stopPropagation()}>
          {toolbar}
          <div className="relative min-h-0 flex-1">{body}</div>
          {timedOut && !blocked && <TimeoutNotice url={url} />}
        </div>
      </div>
    );
  }

  return (
    <aside className={cn("flex h-full shrink-0 flex-col border-l border-line bg-canvas", mode === "split" ? "w-1/2" : "w-[40%] max-md:w-full")} style={{ minWidth: 320 }} aria-label="In-app browser" data-testid="browser-panel" data-mode={mode}>
      {toolbar}
      <div className="relative min-h-0 flex-1">{body}</div>
      {timedOut && !blocked && <TimeoutNotice url={url} />}
    </aside>
  );
}

function BlockedState({ url, reason }: { url: string; reason?: string }) {
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return url;
    }
  })();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center" role="status" data-testid="browser-blocked">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-warning/10 text-warning">
        <AlertTriangle className="h-5 w-5" strokeWidth={1.5} />
      </span>
      <p className="font-serif text-[20px] text-ink">{host} blocks embedding</p>
      <p className="max-w-[40ch] text-[13.5px] leading-relaxed text-ink-muted">
        This site sends {reason ?? "headers that forbid iframes"}, so it cannot be shown inside CodePilot. {reason?.includes("blocked") || reason?.includes("not on the list") ? "" : "Ask the agent to fetch and summarize the page instead."}
      </p>
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-button bg-ink px-3 text-[13px] font-medium text-canvas hover:bg-ink/85">
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} /> Open in new tab
        </a>
        {reason && <p className="w-full font-mono text-[11.5px] text-ink-muted">{reason}</p>}
      </div>
    </div>
  );
}

function TimeoutNotice({ url }: { url: string }) {
  return (
    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 border-t border-line bg-surface px-3 py-1.5 text-[12.5px] text-ink-muted">
      <span>The page did not finish loading. It may block embedding.</span>
      <a href={url} target="_blank" rel="noopener noreferrer" className="shrink-0 text-accent hover:underline">
        Open in new tab
      </a>
    </div>
  );
}
