"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, FileArchive, FilePlus2, ImageOff, Plus, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SkillChip } from "@/components/chat/SkillChip";
import { SlashCommandMenu } from "@/components/chat/SlashCommandMenu";
import { SkillPicker } from "@/components/skills/SkillPicker";
import { AttachmentPreview } from "@/components/upload/AttachmentPreview";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useChatStore } from "@/lib/client/chat-store";
import { useSettingsStore } from "@/lib/client/settings-store";
import { AgentToggle } from "@/components/agent/AgentToggle";
import { completeSlashQuery, detectSlashQuery, insertCommand, parseSlashCommands, removeCommand } from "@/lib/skills/parser";
import { describeAttachmentIssues } from "@/lib/ai/attachmentText";
import { getModelMeta, modelSupportsVision } from "@/lib/ai/models";
import { ACCEPTED_EXTENSIONS } from "@/lib/upload/extensions";
import type { SkillRecord } from "@/lib/ai/protocol";
import { cn, formatSeconds } from "@/lib/utils";

const MAX_HEIGHT = 200;

type PendingWarning = { code: "vision" | "audio"; fileIds: string[] };

export function ChatInput() {
  const sendMessage = useChatStore((s) => s.sendMessage);
  const stop = useChatStore((s) => s.stop);
  const skills = useChatStore((s) => s.skills);
  const rateLimit = useChatStore((s) => s.rateLimit);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const pendingInsert = useChatStore((s) => s.pendingInsert);
  const consumeInsert = useChatStore((s) => s.consumeInsert);
  const attachments = useChatStore((s) => s.attachments);
  const uploadAttachments = useChatStore((s) => s.uploadAttachments);
  const removeAttachment = useChatStore((s) => s.removeAttachment);
  const online = useChatStore((s) => s.online);
  const autoInvoke = useSettingsStore((s) => s.autoInvoke);
  const defaultModel = useSettingsStore((s) => s.defaultModel);
  const setDefaultModel = useSettingsStore((s) => s.setDefaultModel);
  const agentMode = useSettingsStore((s) => s.agentMode);

  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [slash, setSlash] = useState<{ query: string; start: number } | null>(null);
  const [menuIndex, setMenuIndex] = useState(0);
  const [warning, setWarning] = useState<PendingWarning | null>(null);
  const [warningText, setWarningText] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const enabled: SkillRecord[] = skills.filter((s) => s.enabled);
  const chips = parseSlashCommands(text, enabled).skills;
  const limitReached = rateLimit.remaining <= 0 && rateLimit.count >= rateLimit.limit;
  const ready = attachments.filter((a) => a.file && !a.error);
  const uploading = attachments.some((a) => !a.file && !a.error);

  const matches = slash
    ? enabled
        .filter((s) => s.name.startsWith(slash.query) || s.name.includes(slash.query) || s.displayName.toLowerCase().includes(slash.query))
        .sort((a, b) => Number(b.name.startsWith(slash!.query)) - Number(a.name.startsWith(slash!.query)))
    : [];

  // Auto-resize up to MAX_HEIGHT, then scroll.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "0px";
    const next = Math.min(el.scrollHeight, MAX_HEIGHT);
    el.style.height = `${next}px`;
    el.style.overflowY = el.scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
  }, [text]);

  // Insert requests coming from the command palette, the empty-state cards or a quote.
  useEffect(() => {
    if (!pendingInsert) return;
    const { text: next, caret: c } = insertCommand(text, text.length, pendingInsert.trim().replace(/^\//, ""));
    setText(next);
    setCaret(c);
    consumeInsert();
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(c, c);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingInsert]);

  // While blocked, keep polling the server counter so the send button unlocks as soon as the window slides.
  useEffect(() => {
    if (!limitReached) return;
    const id = window.setInterval(() => {
      fetch("/api/settings")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && useChatStore.setState({ rateLimit: d.rateLimit }))
        .catch(() => {});
    }, 5000);
    return () => window.clearInterval(id);
  }, [limitReached]);

  const refreshSlash = (value: string, index: number) => {
    const hit = detectSlashQuery(value, index);
    setSlash(hit);
    if (hit) setMenuIndex(0);
  };

  const applySkill = (skill: SkillRecord) => {
    if (!slash) return;
    const { text: next, caret: c } = completeSlashQuery(text, caret, slash.start, skill.name);
    setText(next);
    setCaret(c);
    setSlash(null);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(c, c);
    });
  };

  const pickFromMenu = (name: string) => {
    const { text: next, caret: c } = insertCommand(text, text.length, name);
    setText(next);
    setCaret(c);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(c, c);
    });
  };

  const pickFiles = (onlyZip?: boolean) => {
    const input = fileRef.current;
    if (!input) return;
    input.value = "";
    input.accept = onlyZip ? ".zip" : ACCEPTED_EXTENSIONS;
    input.click();
  };

  const onFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    void uploadAttachments([...list]);
  };

  const submit = (opts: { imagesAsText?: boolean } = {}) => {
    if ((!text.trim() && ready.length === 0) || isStreaming || limitReached || uploading) return;
    const fileIds = ready.map((a) => a.file!.id);
    const files = ready.map((a) => a.file!);
    const issues = describeAttachmentIssues(files, modelSupportsVision(defaultModel));

    // Audio/video: informational, the message still goes out.
    const audioIssue = issues.find((i) => i.code === "audio");
    if (audioIssue) toast.warning(audioIssue.message, { action: { label: "Open Files", onClick: () => useSettingsStore.getState().setPanel({ open: true, tab: "files" }) } });
    const videoIssue = issues.find((i) => i.code === "video");
    if (videoIssue) toast.message(videoIssue.message);

    // Vision: the user decides whether to send images as text.
    const visionIssue = issues.find((i) => i.code === "vision");
    if (visionIssue && opts.imagesAsText === undefined) {
      setWarning({ code: "vision", fileIds });
      setWarningText(text);
      return;
    }

    const outgoing = text;
    setText("");
    setSlash(null);
    void sendMessage(outgoing, { fileIds, imagesAsText: opts.imagesAsText === true, agent: agentMode });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (slash) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setMenuIndex((i) => (matches.length ? (i + 1) % matches.length : 0));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setMenuIndex((i) => (matches.length ? (i - 1 + matches.length) % matches.length : 0));
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && matches[menuIndex]) {
        e.preventDefault();
        applySkill(matches[menuIndex]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSlash(null);
        return;
      }
    }
    if (e.key === "Enter" && (!e.shiftKey || e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit();
    }
  };

  const blocked = !text.trim() && ready.length === 0;

  return (
    <div className="mx-auto w-full max-w-[var(--chat-max-width,768px)] px-3 pb-3 md:px-6 md:pb-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        aria-label="Send a message"
        data-agent={agentMode || undefined}
        className={cn("rounded-card border bg-surface shadow-soft transition-colors duration-150 focus-within:border-ink/30", agentMode ? "border-accent/50 focus-within:border-accent" : "border-line")}
      >
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3" role="list" aria-label="Attachments">
            {attachments.map((a) => (
              <AttachmentPreview key={a.localId} item={a} onRemove={() => removeAttachment(a.localId)} />
            ))}
          </div>
        )}
        {chips.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-3 pt-3">
            {chips.map((s) => (
              <SkillChip key={s.id} name={s.name} icon={s.icon} onRemove={() => setText(removeCommand(text, s.name))} />
            ))}
          </div>
        )}
        <div className="relative">
          <textarea
            ref={textareaRef}
            value={text}
            rows={1}
            placeholder={online ? (agentMode ? "Ask the agent to do something: create a skill, open a page, build a site…" : "Message CodePilot, or type / to use a skill") : "You are offline. Reconnect to send messages."}
            aria-label="Message"
            onChange={(e) => {
              setText(e.target.value);
              setCaret(e.target.selectionStart);
              refreshSlash(e.target.value, e.target.selectionStart);
            }}
            onKeyDown={onKeyDown}
            onKeyUp={(e) => {
              setCaret(e.currentTarget.selectionStart);
              refreshSlash(text, e.currentTarget.selectionStart);
            }}
            onClick={(e) => {
              setCaret(e.currentTarget.selectionStart);
              refreshSlash(text, e.currentTarget.selectionStart);
            }}
            onPaste={(e) => {
              const files = [...e.clipboardData.files];
              if (files.length) {
                e.preventDefault();
                void uploadAttachments(files);
              }
            }}
            className="chat-text block w-full resize-none bg-transparent px-4 pb-2 pt-3.5 text-ink placeholder:text-ink-muted/70 focus:outline-none"
          />
          {slash && <SlashCommandMenu skills={matches} index={menuIndex} onHover={setMenuIndex} onPick={applySkill} />}
        </div>
        <div className="flex items-center justify-between gap-2 px-2 pb-2">
          <div className="flex items-center gap-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Attach a file" title="Attach a file" disabled={isStreaming}>
                  <Plus className="h-4 w-4" strokeWidth={1.5} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="top">
                <DropdownMenuItem onSelect={() => pickFiles(false)}>
                  <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Upload file
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => pickFiles(true)}>
                  <FileArchive className="h-3.5 w-3.5" strokeWidth={1.5} /> Upload ZIP
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <SkillPicker skills={enabled} onPick={pickFromMenu} disabled={isStreaming} />
            <AgentToggle disabled={isStreaming} />
            {autoInvoke && !agentMode && <span className="hidden text-[12px] text-ink-muted sm:inline">Skills can match automatically</span>}
            {agentMode && <span className="hidden text-[12px] text-accent sm:inline">Tools enabled</span>}
          </div>
          <div className="flex items-center gap-2">
            {!online && <span className="inline-flex items-center gap-1.5 text-[12px] text-warning"><span className="h-1.5 w-1.5 rounded-full bg-warning" /> Offline</span>}
            {uploading && <span className="text-[12px] text-ink-muted">Uploading</span>}
            {limitReached && <span className="text-[12px] text-warning">Limit reached, retry in {formatSeconds(rateLimit.retryAfterMs)}</span>}
            <span className="hidden text-[12px] text-ink-muted md:inline">Enter to send · Shift+Enter for a new line</span>
            {isStreaming ? (
              <Button variant="secondary" size="icon" onClick={stop} aria-label="Stop generating" title="Stop generating">
                <Square className="h-3.5 w-3.5 fill-current" strokeWidth={1.5} />
              </Button>
            ) : (
              <Button variant="accent" size="icon" type="submit" aria-label="Send message" disabled={blocked || limitReached || uploading || !online} className={cn(ready.length > 0 && "relative")}>
                <ArrowUp className="h-4 w-4" strokeWidth={1.5} />
                {ready.length > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-ink px-1 text-[10px] font-medium text-canvas">{ready.length}</span>}
              </Button>
            )}
          </div>
        </div>
      </form>
      <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
      {limitReached && (
        <p className="mt-2 px-1 text-[12px] text-ink-muted">
          You have used all {rateLimit.limit} requests for this minute. The window resets in {formatSeconds(rateLimit.retryAfterMs)}.
        </p>
      )}

      <Dialog open={warning !== null} onOpenChange={(o) => !o && setWarning(null)}>
        <DialogContent className="max-w-md">
          <DialogTitle className="flex items-center gap-2">
            <ImageOff className="h-5 w-5 text-warning" strokeWidth={1.5} /> This model does not support images
          </DialogTitle>
          <DialogDescription>
            {getModelMeta(defaultModel)?.label ?? defaultModel} cannot see images. Switch to a vision-capable model, or send the image names as text placeholders.
          </DialogDescription>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button
              variant="secondary"
              onClick={() => {
                const fallback = "ryna/gemini-3.7-flash";
                setDefaultModel(fallback);
                const ids = warning?.fileIds ?? [];
                setWarning(null);
                if (ids.length) toast.success("Switched to gemini-3.7-flash. Press send to deliver the images.");
              }}
            >
              Switch to a vision model
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                const outgoing = warningText;
                const ids = warning?.fileIds ?? [];
                setWarning(null);
                setText("");
                setSlash(null);
                void sendMessage(outgoing, { fileIds: ids, imagesAsText: true });
              }}
            >
              Send as text
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
