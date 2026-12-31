"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Download, MoreHorizontal, Pencil, Pin, PinOff, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useChatStore } from "@/lib/client/chat-store";
import { downloadFromApi } from "@/lib/client/api";
import { cn } from "@/lib/utils";

interface Props {
  id: string;
  title: string;
  pinned: boolean;
  active: boolean;
  onNavigate: () => void;
}

export function ConversationItem({ id, title, pinned, active, onNavigate }: Props) {
  const router = useRouter();
  const rename = useChatStore((s) => s.renameConversation);
  const remove = useChatStore((s) => s.deleteConversation);
  const pin = useChatStore((s) => s.pinConversation);
  const importConversation = useChatStore((s) => s.importConversation);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [draft, setDraft] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = async () => {
    const next = draft.trim();
    setEditing(false);
    if (next && next !== title) await rename(id, next);
  };

  const exportAs = async (format: "json" | "markdown" | "zip") => {
    try {
      await downloadFromApi(`/api/conversations/${id}/export?format=${format}`, `${title}.${format === "markdown" ? "md" : format}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed.");
    }
  };

  return (
    <div className={cn("group relative flex items-center rounded-[8px] pr-1 transition-colors duration-150", active ? "bg-surface-subtle" : "hover:bg-surface-subtle/70")}>
      {editing ? (
        <form
          className="flex min-w-0 flex-1 items-center gap-1 px-2 py-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            void commit();
          }}
        >
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void commit()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setDraft(title);
                setEditing(false);
              }
            }}
            className="min-w-0 flex-1 rounded-[4px] border border-line bg-surface px-1.5 py-0.5 text-[14px] text-ink focus:outline-none"
            aria-label="Conversation title"
            maxLength={120}
          />
          <button type="submit" aria-label="Save title" className="rounded-[4px] p-1 text-ink-muted hover:text-ink">
            <Check className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            aria-label="Cancel"
            className="rounded-[4px] p-1 text-ink-muted hover:text-ink"
            onClick={() => {
              setDraft(title);
              setEditing(false);
            }}
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </form>
      ) : (
        <>
          <button type="button" onClick={onNavigate} onDoubleClick={() => { setDraft(title); setEditing(true); }} className={cn("flex min-w-0 flex-1 items-center gap-1.5 px-3 py-[7px] text-left text-[14px] text-ink")} title={`${title}${pinned ? " · pinned" : ""} · double-click to rename`}>
            {pinned && <Pin className="h-3 w-3 shrink-0 text-accent" strokeWidth={1.5} aria-label="Pinned" />}
            <span className="truncate">{title}</span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Conversation options"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-ink-muted opacity-0 transition-opacity duration-150 hover:bg-line/60 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
              >
                <MoreHorizontal className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="right">
              <DropdownMenuItem
                onSelect={() => {
                  setDraft(title);
                  setEditing(true);
                }}
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} /> Rename chat
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void pin(id, !pinned)}>
                {pinned ? <PinOff className="h-3.5 w-3.5" strokeWidth={1.5} /> : <Pin className="h-3.5 w-3.5" strokeWidth={1.5} />} {pinned ? "Unpin" : "Pin to top"}
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Download className="h-3.5 w-3.5" strokeWidth={1.5} /> Export
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem onSelect={() => void exportAs("zip")}>ZIP (chat + artifacts + files)</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void exportAs("json")}>JSON (raw)</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void exportAs("markdown")}>Markdown (readable)</DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuItem
                onSelect={() => {
                  const input = document.createElement("input");
                  input.type = "file";
                  input.accept = ".json,.zip,application/json,application/zip";
                  input.onchange = async () => {
                    const f = input.files?.[0];
                    if (!f) return;
                    try {
                      const newId = await importConversation(f);
                      if (newId) router.push(`/chat/${newId}`);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Import failed.");
                    }
                  };
                  input.click();
                }}
              >
                <Upload className="h-3.5 w-3.5" strokeWidth={1.5} /> Import chat
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setConfirming(true)}>
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Delete chat
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Dialog open={confirming} onOpenChange={setConfirming}>
            <DialogContent className="max-w-sm">
              <DialogTitle>Delete this chat?</DialogTitle>
              <DialogDescription>"{title}" and all of its messages, files and artifacts will be removed. This cannot be undone.</DialogDescription>
              <div className="mt-5 flex justify-end gap-2">
                <DialogClose asChild><Button variant="secondary">Keep chat</Button></DialogClose>
                <Button variant="danger" onClick={() => { setConfirming(false); void remove(id); }}>Delete chat</Button>
              </div>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
