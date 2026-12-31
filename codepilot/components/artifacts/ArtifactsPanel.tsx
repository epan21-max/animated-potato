"use client";

import { useEffect, useMemo, useState } from "react";
import { FileCode2, FolderInput, Search } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useChatStore } from "@/lib/client/chat-store";
import { ArtifactPreview } from "@/components/artifacts/ArtifactPreview";
import HtmlPreview from "@/components/artifacts/HtmlPreview";
import { ARTIFACT_FILTERS, ArtifactTree, matchesFilter, type ArtifactFilter } from "@/components/artifacts/ArtifactTree";
import { SidebarExpandButton } from "@/components/layout/SidebarExpandButton";
import { cn } from "@/lib/utils";

/** Artifacts tab: filter + search, file tree, preview. */
export function ArtifactsPanel() {
  const artifacts = useChatStore((s) => s.artifacts);
  const artifactsLoaded = useChatStore((s) => s.artifactsLoaded);
  const conversationId = useChatStore((s) => s.conversationId);
  const loadArtifacts = useChatStore((s) => s.loadArtifacts);
  const [filter, setFilter] = useState<ArtifactFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    void loadArtifacts(conversationId);
  }, [conversationId, loadArtifacts]);

  // Command palette: "Import artifact from another chat".
  useEffect(() => {
    const handler = () => setImportOpen(true);
    window.addEventListener("codepilot:import-artifact", handler);
    return () => window.removeEventListener("codepilot:import-artifact", handler);
  }, []);

  // Open from a "Saved to artifacts" badge on a code block.
  useEffect(() => {
    const handler = (e: Event) => {
      const path = (e as CustomEvent<string>).detail;
      const hit = useChatStore.getState().artifacts.find((a) => a.path === path);
      if (hit) setSelectedId(hit.id);
    };
    window.addEventListener("codepilot:open-artifact", handler);
    return () => window.removeEventListener("codepilot:open-artifact", handler);
  }, []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return artifacts.filter((a) => matchesFilter(a, filter) && (!q || a.path.toLowerCase().includes(q)));
  }, [artifacts, filter, query]);

  const selected = artifacts.find((a) => a.id === selectedId) ?? null;
  useEffect(() => {
    if (selectedId && !artifacts.some((a) => a.id === selectedId)) setSelectedId(null);
  }, [artifacts, selectedId]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-line px-2 py-2">
        <SidebarExpandButton />
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" strokeWidth={1.5} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search artifacts" aria-label="Search artifacts" className="h-7 w-full rounded-button border border-transparent bg-surface-subtle pl-7 pr-2 text-[12.5px] text-ink placeholder:text-ink-muted/70 focus:border-line focus:bg-surface focus:outline-none" />
        </label>
        {conversationId && (
          <Button variant="ghost" size="icon-sm" aria-label="Import artifact from another chat" title="Import artifact from another chat" onClick={() => setImportOpen(true)}>
            <FolderInput className="h-3.5 w-3.5" strokeWidth={1.5} />
          </Button>
        )}
      </div>
      <div className="flex shrink-0 gap-1 border-b border-line px-2 py-1.5" role="tablist" aria-label="Artifact types">
        {ARTIFACT_FILTERS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)} className={cn("h-6 rounded-[6px] px-2 text-[12px] transition-colors", filter === f.id ? "bg-ink text-canvas" : "text-ink-muted hover:bg-surface-subtle hover:text-ink")}>
            {f.label}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {artifactsLoaded && visible.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-[14px] text-ink">No artifacts yet</p>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-muted">{query || filter !== "all" ? "Nothing matches this filter." : "Files created by the assistant or uploaded by you will appear here."}</p>
          </div>
        ) : (
          <>
            <ArtifactTree artifacts={visible} selectedId={selectedId} onSelect={(a) => setSelectedId(a.id)} />
            {selected ? (
              <div className="flex min-h-[240px] flex-[1_1_60%] flex-col border-t border-line">
                <ArtifactPreview artifact={selected} artifacts={artifacts} onChanged={() => void loadArtifacts(conversationId)} onDeleted={() => { setSelectedId(null); void loadArtifacts(conversationId); }} onExpand={() => setExpanded(true)} />
              </div>
            ) : (
              <p className="border-t border-line px-4 py-6 text-[12.5px] text-ink-muted">Select a file to preview, edit or download it.</p>
            )}
          </>
        )}
      </div>

      <ImportArtifactDialog open={importOpen} onOpenChange={setImportOpen} exclude={conversationId} onImported={() => void loadArtifacts(conversationId)} />

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent hideClose className="flex h-[90vh] max-w-[min(1400px,96vw)] flex-col gap-0 p-0">
          <DialogTitle className="sr-only">HTML preview</DialogTitle>
          {selected && <HtmlPreview html={selected.content} files={artifacts.filter((a) => a.id !== selected.id).map((a) => ({ path: a.path, content: a.content }))} htmlPath={selected.path} expanded onCollapse={() => setExpanded(false)} />}
          <button type="button" onClick={() => setExpanded(false)} aria-label="Close preview" className="absolute right-3 top-3 z-10 rounded-[6px] bg-surface/90 px-2 py-1 text-[12px] text-ink shadow-soft">Close</button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

interface ImportGroup {
  conversationId: string;
  title: string;
  artifacts: { id: string; name: string; path: string; kind: string; language: string; updatedAt: string }[];
}

/** Lists the artifacts of every other conversation and copies the chosen one into the current chat. */
function ImportArtifactDialog({ open, onOpenChange, exclude, onImported }: { open: boolean; onOpenChange: (o: boolean) => void; exclude: string | null; onImported: () => void }) {
  const [groups, setGroups] = useState<ImportGroup[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setGroups(null);
    fetch(`/api/artifacts?other=1${exclude ? `&exclude=${encodeURIComponent(exclude)}` : ""}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setGroups(d?.groups ?? []))
      .catch(() => setGroups([]));
  }, [open, exclude]);

  const copy = async (id: string) => {
    if (!exclude) return;
    setBusy(id);
    try {
      const res = await fetch("/api/artifacts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId: exclude, fromArtifactId: id }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not import the artifact.");
      toast.success(`Imported ${body.artifact.path}`);
      onImported();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not import the artifact.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogTitle className="flex items-center gap-2">
          <FolderInput className="h-5 w-5 text-ink-muted" strokeWidth={1.5} /> Import artifact from another chat
        </DialogTitle>
        <div className="mt-3 max-h-[420px] overflow-y-auto">
          {groups === null && <p className="text-[13.5px] text-ink-muted">Looking through other chats</p>}
          {groups?.length === 0 && <p className="text-[13.5px] text-ink-muted">No other chat has artifacts yet.</p>}
          {groups?.map((g) => (
            <section key={g.conversationId} className="mb-3">
              <h3 className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">{g.title}</h3>
              <ul className="mt-1 flex flex-col gap-0.5">
                {g.artifacts.map((a) => (
                  <li key={a.id}>
                    <button type="button" disabled={busy !== null} onClick={() => void copy(a.id)} className="flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13.5px] text-ink hover:bg-surface-subtle disabled:opacity-60">
                      <FileCode2 className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />
                      <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{a.path}</span>
                      <span className="text-[11.5px] text-ink-muted">{a.kind}</span>
                      {busy === a.id && <span className="text-[11.5px] text-ink-muted">Importing</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
