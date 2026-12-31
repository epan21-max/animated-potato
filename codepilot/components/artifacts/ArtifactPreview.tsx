"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, Copy, Download, FilePenLine, MessageSquarePlus, Pencil, Trash2 } from "lucide-react";
import type { ArtifactRecord } from "@/lib/ai/protocol";
import { ArtifactVersionHistory } from "@/components/artifacts/ArtifactVersionHistory";
import HtmlPreview from "@/components/artifacts/HtmlPreview";
import { Markdown } from "@/components/markdown/Markdown";
import { CodeBlock } from "@/components/markdown/CodeBlock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useChatStore } from "@/lib/client/chat-store";
import { cn, formatBytesClient } from "@/lib/utils";

interface Props {
  artifact: ArtifactRecord;
  artifacts: ArtifactRecord[];
  onChanged: () => void;
  onDeleted: () => void;
  onExpand?: () => void;
}

type Mode = "preview" | "edit";

/** Single artifact: preview (HTML sandbox / markdown / code / image), inline editor, rename, download, version history. */
export function ArtifactPreview({ artifact, artifacts, onChanged, onDeleted, onExpand }: Props) {
  const [mode, setMode] = useState<Mode>("preview");
  const [draft, setDraft] = useState(artifact.content);
  const [saving, setSaving] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(artifact.path);
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const requestInsert = useChatStore((s) => s.requestInsert);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const siblings = useMemo(() => artifacts.filter((a) => a.id !== artifact.id && (a.kind === "css" || a.kind === "code" || a.language === "javascript" || a.language === "css")).map((a) => ({ path: a.path, content: a.content })), [artifacts, artifact.id]);

  // Binary artifacts (PNG, JPG, MP4) keep their bytes in a file served by `binary.url`; there is no text to edit, copy or send.
  const binary = artifact.binary ?? null;
  const isBinaryVideo = binary?.mimeType.startsWith("video/") ?? false;

  const patch = async (data: Record<string, unknown>, okMessage?: string) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/artifacts/${artifact.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not update the artifact.");
      onChanged();
      if (okMessage) toast.success(okMessage);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the artifact.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (draft === artifact.content) {
      setMode("preview");
      return;
    }
    if (await patch({ content: draft }, "Saved. The previous version is kept in the history.")) setMode("preview");
  };

  const remove = async () => {
    const res = await fetch(`/api/artifacts/${artifact.id}`, { method: "DELETE" });
    if (!res.ok && res.status !== 204) {
      toast.error("Could not delete the artifact.");
      return;
    }
    toast.success(`Deleted ${artifact.path}`);
    setConfirming(false);
    onDeleted();
  };

  const copy = async () => {
    await navigator.clipboard.writeText(artifact.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const sendToChat = () => {
    const snippet = artifact.content.length > 12_000 ? `${artifact.content.slice(0, 12_000)}\n[... truncated]` : artifact.content;
    const lang = artifact.language === "text" ? "" : artifact.language;
    requestInsert(`Use this file (${artifact.path}):\n\`\`\`${lang}\n${snippet}\n\`\`\`\n\n`);
    window.scrollTo({ top: document.body.scrollHeight });
    toast.message(`${artifact.name} attached to the next message`);
  };

  const saveBlob = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = artifact.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  /** Binary files download their real bytes from the server; text artifacts are saved from the editor content. */
  const download = async () => {
    if (!binary) {
      saveBlob(new Blob([artifact.content], { type: "text/plain;charset=utf-8" }));
      return;
    }
    try {
      const res = await fetch(`${binary.url}?download=1`);
      if (!res.ok) throw new Error("Could not download the file.");
      saveBlob(await res.blob());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not download the file.");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-line px-2 py-1.5">
        {renaming ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-1"
            onSubmit={async (e) => {
              e.preventDefault();
              if (name.trim() && name.trim() !== artifact.path && (await patch({ path: name.trim() }))) setRenaming(false);
              else setRenaming(false);
            }}
          >
            <Input value={name} onChange={(e) => setName(e.target.value)} aria-label="Artifact path" className="h-7 font-mono text-[12.5px]" autoFocus />
            <Button variant="ghost" size="sm" type="submit" className="h-7">Save</Button>
          </form>
        ) : (
          <button type="button" onClick={() => { setName(artifact.path); setRenaming(true); }} className="group flex min-w-0 flex-1 items-center gap-1.5 rounded-[4px] px-1 py-0.5 text-left hover:bg-surface-subtle" title="Rename">
            <span className="truncate font-mono text-[12.5px] text-ink">{artifact.path}</span>
            <Pencil className="h-3 w-3 shrink-0 text-ink-muted opacity-0 group-hover:opacity-100" strokeWidth={1.5} />
          </button>
        )}
        <span className="text-[11px] text-ink-muted">{formatBytesClient(artifact.size)}</span>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line px-2 py-1.5" role="toolbar" aria-label="Artifact actions">
        {artifact.kind !== "image" && !binary && (
          <Button variant={mode === "edit" ? "secondary" : "ghost"} size="sm" className="h-7 px-2 text-[12px]" onClick={() => { setDraft(artifact.content); setMode((m) => (m === "edit" ? "preview" : "edit")); }}>
            <FilePenLine className="h-3.5 w-3.5" strokeWidth={1.5} /> {mode === "edit" ? "Preview" : "Edit"}
          </Button>
        )}
        {mode === "edit" ? (
          <>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-[12px]" onClick={() => { setDraft(artifact.content); setMode("preview"); }}>Cancel</Button>
            <Button variant="primary" size="sm" className="h-7 px-2 text-[12px]" onClick={() => void save()} disabled={saving}>{saving ? "Saving" : "Save"}</Button>
          </>
        ) : (
          <>
            {!binary && (
              <>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-[12px]" onClick={() => void copy()}>
                  {copied ? <Check className="h-3.5 w-3.5 text-success" strokeWidth={1.5} /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />} Copy
                </Button>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-[12px]" onClick={sendToChat}>
                  <MessageSquarePlus className="h-3.5 w-3.5" strokeWidth={1.5} /> Send to chat
                </Button>
              </>
            )}
            <Button variant="ghost" size="sm" className="h-7 px-2 text-[12px]" onClick={() => void download()}>
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} /> Download
            </Button>
          </>
        )}
        <Button variant="danger" size="icon-sm" className="ml-auto h-7 w-7" aria-label={`Delete ${artifact.name}`} onClick={() => setConfirming(true)}>
          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
        </Button>
      </div>

      <div className={cn("min-h-0 flex-1", artifact.kind === "html" ? "" : "overflow-y-auto")}>
        {mode === "edit" ? (
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            spellCheck={false}
            aria-label={`Edit ${artifact.name}`}
            className="h-full w-full resize-none bg-transparent px-3 py-2 font-mono text-[12.5px] leading-[1.6] text-ink focus:outline-none"
          />
        ) : artifact.kind === "html" ? (
          <HtmlPreview html={artifact.content} files={siblings} htmlPath={artifact.path} onExpand={onExpand} />
        ) : artifact.kind === "markdown" ? (
          <div className="px-3 py-2">
            <Markdown content={artifact.content} />
          </div>
        ) : binary && isBinaryVideo ? (
          <video src={binary.url} controls preload="metadata" className="max-h-full max-w-full p-3">
            Your browser cannot play this video. <a href={`${binary.url}?download=1`} className="underline">Download it</a>.
          </video>
        ) : binary ? (
          <img src={binary.url} alt={artifact.name} className="max-h-full max-w-full object-contain p-3" />
        ) : artifact.kind === "image" ? (
          <img src={`data:${artifact.language === "svg" ? "image/svg+xml" : "image/png"};base64,${artifact.content}`} alt={artifact.name} className="max-h-full max-w-full object-contain p-3" />
        ) : (
          <div className="px-3 py-2">
            <CodeBlock code={artifact.content} language={artifact.language} filename={artifact.name} eager />
          </div>
        )}
      </div>

      <ArtifactVersionHistory artifact={artifact} onRestored={onChanged} />

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Delete {artifact.path}?</DialogTitle>
          <DialogDescription>The file and its version history are removed from this conversation.</DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <DialogClose asChild><Button variant="secondary">Keep file</Button></DialogClose>
            <Button variant="danger" onClick={() => void remove()}>Delete</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
