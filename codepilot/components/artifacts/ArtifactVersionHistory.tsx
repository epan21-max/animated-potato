"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { History, RotateCcw } from "lucide-react";
import type { ArtifactRecord } from "@/lib/ai/protocol";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Version {
  id: string;
  content: string;
  createdAt: string;
  /** Set when the archived version was a binary file (PNG, JPG, MP4). */
  binary?: { mimeType: string; size: number; url: string } | null;
}

/** Collapsible list of previous contents; restoring one keeps the current text as a new version. */
export function ArtifactVersionHistory({ artifact, onRestored }: { artifact: ArtifactRecord; onRestored: () => void }) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    setVersions(null);
    setPreview(null);
  }, [artifact.id, artifact.versionCount]);

  useEffect(() => {
    if (!open || versions) return;
    fetch(`/api/artifacts/${artifact.id}/versions`)
      .then(async (res) => (res.ok ? ((await res.json()) as { versions: Version[] }) : null))
      .then((data) => data && setVersions(data.versions))
      .catch(() => setVersions([]));
  }, [open, versions, artifact.id]);

  const restore = async (versionId: string) => {
    try {
      const res = await fetch(`/api/artifacts/${artifact.id}/versions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ versionId }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not restore the version.");
      toast.success("Version restored. The previous content was kept in the history.");
      setVersions(null);
      setPreview(null);
      onRestored();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not restore the version.");
    }
  };

  if (artifact.versionCount === 0) return null;

  return (
    <div className="shrink-0 border-t border-line">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-2 text-left text-[12.5px] text-ink-muted hover:bg-surface-subtle hover:text-ink">
        <History className="h-3.5 w-3.5" strokeWidth={1.5} />
        <span className="flex-1">Version history ({artifact.versionCount})</span>
        <span className="text-[11px]">updated {new Date(artifact.updatedAt).toLocaleString()}</span>
      </button>
      {open && (
        <ul className="max-h-48 overflow-y-auto px-2 pb-2">
          {versions === null && <li className="px-2 py-1 text-[12px] text-ink-muted">Loading</li>}
          {versions?.length === 0 && <li className="px-2 py-1 text-[12px] text-ink-muted">No earlier versions.</li>}
          {versions?.map((v) => (
            <li key={v.id} className="rounded-[6px] px-2 py-1 hover:bg-surface-subtle">
              <div className="flex items-center gap-2 text-[12px]">
                <span className="flex-1 text-ink-muted">{new Date(v.createdAt).toLocaleString()}</span>
                <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[11.5px]" onClick={() => setPreview(preview === v.id ? null : v.id)}>View</Button>
                <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[11.5px]" onClick={() => void restore(v.id)}>
                  <RotateCcw className="h-3 w-3" strokeWidth={1.5} /> Restore
                </Button>
              </div>
              {preview === v.id && v.binary && (
                v.binary.mimeType.startsWith("image/") ? (
                  <img src={v.binary.url} alt={`${artifact.name} (earlier version)`} className="mt-1 max-h-40 rounded-[6px] object-contain p-2" />
                ) : (
                  <video src={v.binary.url} controls className="mt-1 max-h-40 rounded-[6px] p-2" />
                )
              )}
              {preview === v.id && !v.binary && <pre className={cn("mt-1 max-h-40 overflow-auto whitespace-pre rounded-[6px] bg-surface-subtle p-2 font-mono text-[11.5px] text-ink")}>{v.content.slice(0, 4000)}</pre>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
