"use client";

import { FileArchive, FileAudio, FileCode, FileImage, FileText, FileVideo, FileType, type LucideIcon } from "lucide-react";
import type { FileKind } from "@/lib/ai/protocol";
import { cn } from "@/lib/utils";

export const FILE_KIND_META: Record<FileKind, { Icon: LucideIcon; label: string; className: string }> = {
  code: { Icon: FileCode, label: "Code", className: "text-accent" },
  image: { Icon: FileImage, label: "Image", className: "text-success" },
  audio: { Icon: FileAudio, label: "Audio", className: "text-warning" },
  pdf: { Icon: FileType, label: "PDF", className: "text-danger" },
  zip: { Icon: FileArchive, label: "ZIP", className: "text-ink-muted" },
  text: { Icon: FileText, label: "Text", className: "text-ink-muted" },
  video: { Icon: FileVideo, label: "Video", className: "text-ink-muted" },
};

export function FileIcon({ kind, className, size = 16 }: { kind: FileKind | string; className?: string; size?: number }) {
  const meta = FILE_KIND_META[(kind as FileKind) in FILE_KIND_META ? (kind as FileKind) : "text"];
  const Icon = meta.Icon;
  return <Icon className={cn("shrink-0", meta.className, className)} size={size} strokeWidth={1.5} aria-hidden="true" />;
}
