"use client";

import { useRef, useState } from "react";
import { AlertCircle, Play, Square, X } from "lucide-react";
import { FileIcon } from "@/components/upload/FileIcon";
import type { PendingAttachment } from "@/lib/client/chat-store";
import type { ChatFileRecord } from "@/lib/ai/protocol";
import { cn, formatBytesClient } from "@/lib/utils";

interface Props {
  item: PendingAttachment;
  onRemove: () => void;
}

/** Thumbnail / icon card shown above the textarea for each pending attachment. */
export function AttachmentPreview({ item, onRemove }: Props) {
  const file = item.file;
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);

  const toggleAudio = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      void el.play();
      setPlaying(true);
    }
  };

  return (
    <div className="group relative flex items-center gap-2 rounded-[10px] border border-line bg-surface-subtle py-1.5 pl-1.5 pr-7" role="listitem" aria-label={`Attachment ${item.name}`}>
      {item.previewUrl || file?.previewUrl ? (
        <img src={item.previewUrl ?? file!.previewUrl!} alt="" className="h-12 w-12 rounded-[6px] border border-line object-cover" />
      ) : (
        <span className="flex h-12 w-12 items-center justify-center rounded-[6px] border border-line bg-surface">
          <FileIcon kind={item.kind} size={20} />
        </span>
      )}
      <div className="min-w-0">
        <p className="max-w-[180px] truncate text-[13px] text-ink" title={item.name}>
          {item.name}
        </p>
        <p className="flex items-center gap-1.5 text-[11.5px] text-ink-muted">
          <span>{formatBytesClient(item.size)}</span>
          {file?.kind === "zip" && <span className="rounded-[4px] bg-line/60 px-1 font-medium text-ink">{file.extractedFiles.length} files</span>}
          {file?.kind === "pdf" && file.pages !== undefined && <span>{file.pages} pages</span>}
          {item.error && (
            <span className="inline-flex items-center gap-1 text-danger">
              <AlertCircle className="h-3 w-3" strokeWidth={1.5} /> Failed
            </span>
          )}
        </p>
        {item.progress > 0 && item.progress < 1 && (
          <div className="mt-1 h-1 w-28 overflow-hidden rounded-[2px] bg-line" role="progressbar" aria-valuenow={Math.round(item.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-[2px] bg-accent transition-[width] duration-150" style={{ width: `${item.progress * 100}%` }} />
          </div>
        )}
      </div>
      {file?.kind === "audio" && (
        <>
          <audio ref={audioRef} src={file.previewUrl ?? undefined} preload="none" onEnded={() => setPlaying(false)} className="hidden" />
          <button type="button" onClick={toggleAudio} aria-label={playing ? "Pause" : "Play"} className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-ink text-canvas hover:bg-ink/85">
            {playing ? <Square className="h-3 w-3 fill-current" strokeWidth={1.5} /> : <Play className="ml-0.5 h-3 w-3 fill-current" strokeWidth={1.5} />}
          </button>
        </>
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${item.name}`}
        className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-[4px] text-ink-muted hover:bg-line/60 hover:text-ink"
      >
        <X className="h-3 w-3" strokeWidth={1.5} />
      </button>
    </div>
  );
}

/** Compact chip for files that were already sent with a message. */
export function SentFileChip({ file, onOpen }: { file: ChatFileRecord; onOpen?: () => void }) {
  const url = file.previewUrl;
  const inner = (
    <>
      {file.kind === "image" ? (
        <img src={url ?? undefined} alt={file.filename} className="h-9 w-9 rounded-[4px] border border-line object-cover" />
      ) : (
        <span className="flex h-9 w-9 items-center justify-center rounded-[4px] border border-line bg-surface">
          <FileIcon kind={file.kind} />
        </span>
      )}
      <span className="min-w-0">
        <span className="block max-w-[200px] truncate text-[12.5px]">{file.filename}</span>
        <span className="block text-[11px] text-ink-muted">
          {formatBytesClient(file.size)}
          {file.kind === "zip" && ` · ${file.extractedFiles.length} files`}
          {file.kind === "pdf" && file.pages !== undefined && ` · ${file.pages} pages`}
        </span>
      </span>
    </>
  );
  const className = "flex items-center gap-2 rounded-[8px] border border-line bg-surface-subtle p-1 pr-2 text-left text-ink transition-colors hover:bg-surface";
  if (url && file.kind === "image") {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className={className} onClick={onOpen}>
        {inner}
      </a>
    );
  }
  return (
    <a href={`${url}?download=1`} className={cn(className, "no-underline")} onClick={onOpen}>
      {inner}
    </a>
  );
}
