"use client";

import { useCallback, useState, type ReactNode } from "react";
import { useDropzone } from "react-dropzone";
import { UploadCloud } from "lucide-react";
import { AUDIO_EXT, CODE_EXT, IMAGE_EXT, PDF_EXT, TEXT_EXT, VIDEO_EXT, ZIP_EXT } from "@/lib/upload/extensions";

const exts = (set: Set<string>) => [...set].map((e) => `.${e}`);
const ACCEPT: Record<string, string[]> = {
  "image/*": exts(IMAGE_EXT),
  "audio/*": exts(AUDIO_EXT),
  "video/*": exts(VIDEO_EXT),
  "application/pdf": exts(PDF_EXT),
  "application/zip": exts(ZIP_EXT),
  "text/*": exts(CODE_EXT),
  "text/plain": exts(TEXT_EXT),
};
import { useChatStore } from "@/lib/client/chat-store";
import { toast } from "sonner";

interface Props {
  children: ReactNode;
  className?: string;
}

/**
 * Wraps the chat area so files can be dropped anywhere on it. Clicking is left to
 * the input's own controls (`noClick`); only drag-and-drop is handled here.
 */
export function FileDropZone({ children, className }: Props) {
  const uploadAttachments = useChatStore((s) => s.uploadAttachments);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const [dragDepth, setDragDepth] = useState(0);

  const onDrop = useCallback(
    (accepted: File[]) => {
      if (accepted.length === 0) return;
      if (isStreaming) {
        toast.message("Wait for the reply to finish before attaching files.");
        return;
      }
      void uploadAttachments(accepted);
    },
    [uploadAttachments, isStreaming],
  );

  const { getRootProps, isDragActive } = useDropzone({
    onDrop,
    noClick: true,
    noKeyboard: true,
    accept: ACCEPT,
    maxFiles: 10,
    onDragEnter: () => setDragDepth((d) => d + 1),
    onDragLeave: () => setDragDepth((d) => Math.max(0, d - 1)),
    onDropAccepted: () => setDragDepth(0),
    onDropRejected: (_files, event) => {
      setDragDepth(0);
      const reasons = new Set<string>();
      for (const r of _files) for (const e of r.errors) reasons.add(e.message);
      if (reasons.size) toast.warning(`Some files were skipped: ${[...reasons].slice(0, 2).join("; ")}`);
      void event;
    },
  });

  const active = isDragActive || dragDepth > 0;

  return (
    <div
      {...getRootProps({ role: undefined, tabIndex: undefined })}
      className={className}
      aria-label="Drop files to attach them"
    >
      {children}
      {active && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-canvas/80 backdrop-blur-[2px]" aria-hidden="true">
          <div className="flex flex-col items-center gap-2 rounded-card border-2 border-dashed border-accent bg-surface px-8 py-6 text-ink shadow-modal">
            <UploadCloud className="h-6 w-6 text-accent" strokeWidth={1.5} />
            <p className="text-[15px] font-medium">Drop file here</p>
            <p className="text-[12.5px] text-ink-muted">Code, images, PDF, ZIP, audio, video and text files are accepted</p>
          </div>
        </div>
      )}
    </div>
  );
}
