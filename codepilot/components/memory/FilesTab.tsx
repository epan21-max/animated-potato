"use client";

import { useEffect, useState } from "react";
import { Download, Trash2 } from "lucide-react";
import { useChatStore } from "@/lib/client/chat-store";
import type { ChatFileRecord } from "@/lib/ai/protocol";
import { FileIcon } from "@/components/upload/FileIcon";
import { Button } from "@/components/ui/button";
import { formatBytesClient } from "@/lib/utils";
import { EmptyLine } from "@/components/memory/ContextTab";

/** Uploaded files of the conversation (grouped) and the files the assistant created. */
export function FilesTab() {
  const conversationId = useChatStore((s) => s.conversationId);
  const messages = useChatStore((s) => s.messages);
  const artifacts = useChatStore((s) => s.artifacts);
  const [pending, setPending] = useState<ChatFileRecord[]>([]);

  useEffect(() => {
    let alive = true;
    fetch("/api/chat/upload")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && setPending(d.files ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [messages.length]);

  if (!conversationId && messages.length === 0 && pending.length === 0) {
    return <EmptyLine text="Uploaded files will show up here." />;
  }

  const uploaded = messages.flatMap((m) => m.files ?? []);
  const created = artifacts;

  const download = (f: ChatFileRecord) => {
    const a = document.createElement("a");
    a.href = `${f.previewUrl}?download=1`;
    a.download = f.filename;
    a.click();
  };

  const discardPending = async (id: string) => {
    await fetch(`/api/chat/upload?id=${id}`, { method: "DELETE" }).catch(() => {});
    setPending((p) => p.filter((x) => x.id !== id));
  };

  const group = (title: string, items: React.ReactNode, empty: string) => (
    <section>
      <h3 className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">{title}</h3>
      {items === null ? <p className="mt-1 text-[12.5px] text-ink-muted">{empty}</p> : <ul className="mt-2 space-y-1">{items}</ul>}
    </section>
  );

  return (
    <div className="flex flex-col gap-4 overflow-y-auto px-4 py-4">
      {group(
        "Pending uploads",
        pending.length ? pending.map((f) => <FileRow key={f.id} file={f} onDelete={() => void discardPending(f.id)} />) : null,
        "No uploads waiting.",
      )}
      {group(
        "Uploaded",
        uploaded.length ? uploaded.map((f) => <FileRow key={f.id} file={f} onDownload={() => download(f)} />) : null,
        "No uploads yet. Attach files with the + button next to the message box.",
      )}
      {group(
        "Created",
        created.length ? created.map((a) => (
          <li key={a.id} className="flex items-center gap-2 rounded-[6px] px-1 py-1 text-[12.5px] hover:bg-surface-subtle">
            <FileIcon kind={a.kind === "html" ? "code" : a.kind} />
            <span className="min-w-0 flex-1 truncate font-mono text-ink">{a.path}</span>
            <span className="text-[11px] text-ink-muted">{formatBytesClient(a.size)}</span>
          </li>
        )) : null,
        "Files created by the assistant will appear here.",
      )}
      <p className="text-[11.5px] text-ink-muted">Pending uploads that are never sent are removed after 24 hours.</p>
    </div>
  );
}

function FileRow({ file, onDownload, onDelete }: { file: ChatFileRecord; onDelete?: () => void; onDownload?: () => void }) {
  return (
    <li className="flex items-center gap-2 rounded-[6px] px-1 py-1 text-[12.5px] hover:bg-surface-subtle">
      {file.kind === "image" ? <img src={file.previewUrl ?? undefined} alt="" className="h-7 w-7 rounded-[4px] border border-line object-cover" /> : <FileIcon kind={file.kind} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-ink">{file.filename}</span>
        <span className="text-[11px] text-ink-muted">{formatBytesClient(file.size)}{file.kind === "zip" && ` · ${file.extractedFiles.length} files`}</span>
      </span>
      {onDownload && <Button variant="ghost" size="icon-sm" aria-label={`Download ${file.filename}`} onClick={onDownload}><Download className="h-3.5 w-3.5" strokeWidth={1.5} /></Button>}
      {onDelete && <Button variant="ghost" size="icon-sm" aria-label={`Discard ${file.filename}`} onClick={onDelete}><Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} /></Button>}
    </li>
  );
}
