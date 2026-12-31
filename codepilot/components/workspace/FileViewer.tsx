"use client";

import { useEffect, useState } from "react";
import { Pencil, Save, X } from "lucide-react";
import { toast } from "sonner";
import { useWorkspaceStore } from "@/lib/workspace/store";

/** Read-only viewer for the selected file with an Edit mode that saves through the workspace API. */
export function FileViewer() {
  const selected = useWorkspaceStore((s) => s.selected);
  const content = useWorkspaceStore((s) => s.content);
  const save = useWorkspaceStore((s) => s.save);
  const saving = useWorkspaceStore((s) => s.saving);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const language = selected ? (selected.split(".").pop() ?? "") : "";

  useEffect(() => {
    setEditing(false);
  }, [selected]);

  if (!selected) return <p className="p-4 text-[13px] text-ink-muted">Select a file.</p>;

  const onSave = async () => {
    try {
      await save(selected, draft);
      setEditing(false);
      toast.success(`Saved ${selected}`);
    } catch {
      /* toast raised by the store */
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-2">
        <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-ink">{selected}</span>
        <span className="text-[11px] uppercase text-ink-muted">{language}</span>
        {editing ? (
          <>
            <button type="button" onClick={() => setEditing(false)} className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-muted hover:bg-surface-subtle hover:text-ink" aria-label="Cancel editing"><X className="h-3.5 w-3.5" strokeWidth={1.5} /></button>
            <button type="button" onClick={() => void onSave()} disabled={saving} className="inline-flex h-7 items-center gap-1 rounded-[6px] bg-ink px-2 text-[12px] font-medium text-canvas hover:bg-ink/85 disabled:opacity-50"><Save className="h-3 w-3" strokeWidth={1.5} /> {saving ? "Saving" : "Save"}</button>
          </>
        ) : (
          <button type="button" onClick={() => { setDraft(content ?? ""); setEditing(true); }} className="inline-flex h-7 items-center gap-1 rounded-[6px] px-2 text-[12px] text-ink-muted hover:bg-surface-subtle hover:text-ink"><Pencil className="h-3 w-3" strokeWidth={1.5} /> Edit</button>
        )}
      </div>
      {content === null && !editing ? (
        <p className="p-4 text-[13px] text-ink-muted">Loading…</p>
      ) : editing ? (
        <textarea value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} aria-label={`Edit ${selected}`} className="min-h-0 flex-1 resize-none bg-surface p-3 font-mono text-[12px] leading-[1.55] text-ink focus:outline-none" />
      ) : (
        <pre className="min-h-0 flex-1 overflow-auto bg-surface p-3 font-mono text-[12px] leading-[1.55] text-ink" data-testid="file-viewer">{content}</pre>
      )}
    </div>
  );
}

