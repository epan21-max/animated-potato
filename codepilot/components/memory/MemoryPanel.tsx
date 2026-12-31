"use client";

import { useEffect, useRef } from "react";
import { Files, Layers, PanelRightClose, Activity, FolderOpen } from "lucide-react";
import type { PanelTab } from "@/lib/client/settings-store";
import { useSettingsStore } from "@/lib/client/settings-store";
import { ArtifactsPanel } from "@/components/artifacts/ArtifactsPanel";
import { ContextTab } from "@/components/memory/ContextTab";
import { UsageTab } from "@/components/memory/UsageTab";
import { FilesTab } from "@/components/memory/FilesTab";
import { cn } from "@/lib/utils";

const TABS: { id: PanelTab; label: string; Icon: typeof Layers; title: string }[] = [
  { id: "artifacts", label: "Artifacts", Icon: Layers, title: "Toggle the artifacts panel (Cmd/Ctrl+Shift+A)" },
  { id: "files", label: "Files", Icon: FolderOpen, title: "Files uploaded in this chat" },
  { id: "context", label: "Context", Icon: Files, title: "Toggle the memory panel (Cmd/Ctrl+Shift+M)" },
  { id: "usage", label: "Usage", Icon: Activity, title: "Token usage" },
];

export const PANEL_TABS = TABS;

/** Draggable right-hand panel with four tabs: Artifacts, Files, Context (memory), Usage. */
export function MemoryPanel() {
  const open = useSettingsStore((s) => s.panelOpen);
  const tab = useSettingsStore((s) => s.panelTab);
  const width = useSettingsStore((s) => s.panelWidth);
  const setPanel = useSettingsStore((s) => s.setPanel);
  const togglePanel = useSettingsStore((s) => s.togglePanel);
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!dragging.current) return;
      const next = Math.min(720, Math.max(300, window.innerWidth - e.clientX));
      setPanel({ width: next });
    };
    const up = () => {
      dragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [setPanel]);

  if (!open) return null;

  return (
    <aside
      ref={ref}
      // Below md the panel overlays the chat from the right; from md up it sits beside it and can be resized.
      className="absolute inset-y-0 right-0 z-20 flex w-[min(360px,100vw)] flex-col border-l border-line bg-canvas shadow-modal md:relative md:z-auto md:h-full md:w-auto md:shrink-0 md:shadow-none"
      style={{ width: typeof window !== "undefined" && window.innerWidth >= 768 ? width : undefined }}
      aria-label="Memory panel"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        onPointerDown={(e) => {
          dragging.current = true;
          document.body.style.cursor = "col-resize";
          document.body.style.userSelect = "none";
          e.preventDefault();
        }}
        className="absolute -left-1 top-0 z-10 h-full w-2 cursor-col-resize"
      >
        <span className="absolute left-1/2 top-1/2 h-10 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-line" />
      </div>
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line px-2" role="tablist" aria-label="Memory panel tabs">
        {TABS.map(({ id, label, Icon, title }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            title={title}
            onClick={() => setPanel({ tab: id, open: true })}
            className={cn("inline-flex h-8 items-center gap-1.5 rounded-[6px] px-2 text-[12.5px] transition-colors duration-150", tab === id ? "bg-surface-subtle text-ink" : "text-ink-muted hover:bg-surface-subtle/70 hover:text-ink")}
          >
            <Icon className="h-3.5 w-3.5" strokeWidth={1.5} /> {label}
          </button>
        ))}
        <button type="button" aria-label="Close panel" title="Close panel" onClick={() => togglePanel(tab)} className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-muted hover:bg-surface-subtle hover:text-ink">
          <PanelRightClose className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </div>
      <div className="min-h-0 flex-1" role="tabpanel">
        {tab === "artifacts" && <ArtifactsPanel />}
        {tab === "files" && <FilesTab />}
        {tab === "context" && <ContextTab />}
        {tab === "usage" && <UsageTab />}
      </div>
    </aside>
  );
}

