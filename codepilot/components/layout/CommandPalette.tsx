"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "cmdk";
import { ArrowUpRight, Check, Download, FileCode2, Keyboard, LayoutGrid, MessageSquare, Moon, PanelRight, Plus, Settings, Sun, Upload } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { SkillIcon } from "@/components/skills/SkillIcon";
import { useChatStore } from "@/lib/client/chat-store";
import { useSettingsStore } from "@/lib/client/settings-store";
import { MODEL_META } from "@/lib/ai/models";
import { downloadFromApi } from "@/lib/client/api";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onShowShortcuts: () => void;
}

/**
 * Cmd/Ctrl+K: navigation, chat actions, skill invocation, model switching, artifacts
 * and files of the current chat, panel toggles, theme, import/export, shortcuts.
 * Fuzzy matching comes from cmdk.
 */
export function CommandPalette({ open, onOpenChange, onShowShortcuts }: Props) {
  const router = useRouter();
  const conversations = useChatStore((s) => s.conversations);
  const conversationId = useChatStore((s) => s.conversationId);
  const title = useChatStore((s) => s.title);
  const messages = useChatStore((s) => s.messages);
  const artifacts = useChatStore((s) => s.artifacts);
  const skills = useChatStore((s) => s.skills);
  const requestInsert = useChatStore((s) => s.requestInsert);
  const summarize = useChatStore((s) => s.summarize);
  const pinConversation = useChatStore((s) => s.pinConversation);
  const current = conversations.find((c) => c.id === conversationId);
  const model = useSettingsStore((s) => s.defaultModel);
  const setModel = useSettingsStore((s) => s.setDefaultModel);
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const setPanel = useSettingsStore((s) => s.setPanel);
  const toggleSidebar = useSettingsStore((s) => s.toggleSidebar);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const uploadedFiles = useMemo(() => messages.flatMap((m) => m.files ?? []).slice(-20), [messages]);

  const run = (fn: () => void) => () => {
    fn();
    onOpenChange(false);
  };

  const invokeSkill = (name: string) =>
    run(() => {
      requestInsert(`/${name} `);
      router.push("/chat");
    });

  const switchModel = (id: string) =>
    run(() => {
      setModel(id);
      if (conversationId) {
        void fetch(`/api/conversations/${conversationId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: id }) });
      }
    });

  const itemClass = "flex cursor-pointer select-none items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-[14px] text-ink data-[selected=true]:bg-surface-subtle data-[disabled=true]:opacity-50 [&_svg]:shrink-0";
  const groupClass = "[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11.5px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-muted";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className="max-w-xl gap-0 overflow-hidden p-0" aria-describedby={undefined}>
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command loop className="cmdk-root" shouldFilter>
          <CommandInput value={query} onValueChange={setQuery} placeholder="Search chats, skills, models, artifacts…" className="h-12 w-full border-b border-line bg-transparent px-4 font-sans text-[15px] text-ink placeholder:text-ink-muted/70 focus:outline-none" />
          <CommandList className="max-h-[420px] overflow-y-auto p-2">
            <CommandEmpty className="px-3 py-8 text-center text-[13.5px] text-ink-muted">Nothing matches that search.</CommandEmpty>

            <CommandGroup heading="Chat" className={groupClass}>
              <CommandItem value="New chat" onSelect={run(() => router.push("/chat"))} className={itemClass}>
                <Plus className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> New chat
              </CommandItem>
              {conversationId && (
                <>
                  <CommandItem value="Rename current chat" onSelect={run(() => document.dispatchEvent(new CustomEvent("codepilot:rename-chat")))} className={itemClass}>
                    <MessageSquare className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Rename current chat
                  </CommandItem>
                  <CommandItem value={`${current?.pinned ? "Unpin" : "Pin"} current chat`} onSelect={run(() => void pinConversation(conversationId, !current?.pinned))} className={itemClass}>
                    <PanelRight className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> {current?.pinned ? "Unpin" : "Pin"} current chat
                  </CommandItem>
                  <CommandItem value="Summarize conversation" onSelect={run(() => void summarize())} className={itemClass}>
                    <MessageSquare className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Summarize conversation
                  </CommandItem>
                  <CommandItem value="Export current chat as ZIP" onSelect={run(() => void downloadFromApi(`/api/conversations/${conversationId}/export?format=zip`, `${title}.zip`))} className={itemClass}>
                    <Download className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Export current chat as ZIP
                  </CommandItem>
                </>
              )}
              <CommandItem value="Import chat from JSON or ZIP" onSelect={run(() => document.dispatchEvent(new CustomEvent("codepilot:import-chat")))} className={itemClass}>
                <Upload className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Import chat from JSON or ZIP
              </CommandItem>
            </CommandGroup>

            <CommandGroup heading="Artifacts" className={groupClass}>
              {conversationId && (
                <CommandItem value="Import artifact from another chat" onSelect={run(() => { setPanel({ open: true, tab: "artifacts" }); window.dispatchEvent(new CustomEvent("codepilot:import-artifact")); })} className={itemClass}>
                  <Upload className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Import artifact from another chat
                </CommandItem>
              )}
            </CommandGroup>
            {artifacts.length > 0 && (
              <CommandGroup heading="Artifacts in this chat" className={groupClass}>
                {artifacts.map((a) => (
                  <CommandItem key={a.id} value={`artifact ${a.path}`} onSelect={run(() => { setPanel({ open: true, tab: "artifacts" }); window.dispatchEvent(new CustomEvent("codepilot:open-artifact", { detail: a.path })); })} className={itemClass}>
                    <FileCode2 className="h-4 w-4 text-ink-muted" strokeWidth={1.5} />
                    <span className="flex-1 truncate font-mono text-[12.5px]">{a.path}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {uploadedFiles.length > 0 && (
              <CommandGroup heading="Uploaded files" className={groupClass}>
                {uploadedFiles.map((f) => (
                  <CommandItem key={f.id} value={`file ${f.filename}`} onSelect={run(() => { setPanel({ open: true, tab: "files" }); window.dispatchEvent(new CustomEvent("codepilot:open-file", { detail: f.id })); })} className={itemClass}>
                    <FileCode2 className="h-4 w-4 text-ink-muted" strokeWidth={1.5} />
                    <span className="flex-1 truncate">{f.filename}</span>
                    <Badge>{f.kind}</Badge>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            <CommandGroup heading="Navigate" className={groupClass}>
              <CommandItem value="Open skills" onSelect={run(() => router.push("/skills"))} className={itemClass}>
                <LayoutGrid className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Open skills
              </CommandItem>
              <CommandItem value="Open settings" onSelect={run(() => router.push("/settings"))} className={itemClass}>
                <Settings className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Open settings
              </CommandItem>
              {theme !== "light" && (
                <CommandItem value="Switch to light theme" onSelect={run(() => setTheme("light"))} className={itemClass}>
                  <Sun className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Switch to light theme
                </CommandItem>
              )}
              {theme !== "dark" && (
                <CommandItem value="Switch to dark theme" onSelect={run(() => setTheme("dark"))} className={itemClass}>
                  <Moon className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Switch to dark theme
                </CommandItem>
              )}
            </CommandGroup>

            <CommandGroup heading="Panels" className={groupClass}>
              <CommandItem value="Toggle sidebar" onSelect={run(() => toggleSidebar())} className={itemClass}>
                <PanelRight className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Toggle sidebar
              </CommandItem>
              <CommandItem value="Toggle artifacts panel" onSelect={run(() => setPanel({ open: !useSettingsStore.getState().panelOpen || useSettingsStore.getState().panelTab !== "artifacts", tab: "artifacts" }))} className={itemClass}>
                <FileCode2 className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Toggle artifacts panel
              </CommandItem>
              <CommandItem value="Toggle memory panel" onSelect={run(() => setPanel({ open: !useSettingsStore.getState().panelOpen || useSettingsStore.getState().panelTab !== "context", tab: "context" }))} className={itemClass}>
                <PanelRight className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Toggle memory panel
              </CommandItem>
              <CommandItem value="Show keyboard shortcuts" onSelect={run(() => onShowShortcuts())} className={itemClass}>
                <Keyboard className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> Show keyboard shortcuts
              </CommandItem>
            </CommandGroup>

            {skills.filter((s) => s.enabled).length > 0 && (
              <CommandGroup heading="Invoke a skill" className={groupClass}>
                {skills
                  .filter((s) => s.enabled)
                  .map((s) => (
                    <CommandItem key={s.id} value={`skill ${s.name} ${s.displayName}`} onSelect={invokeSkill(s.name)} className={itemClass}>
                      <SkillIcon icon={s.icon} className="text-ink-muted" />
                      <span className="flex-1 truncate">{s.displayName}</span>
                      <span className="font-mono text-[12px] text-accent">/{s.name}</span>
                    </CommandItem>
                  ))}
              </CommandGroup>
            )}

            <CommandGroup heading="Switch model" className={groupClass}>
              {MODEL_META.map((m) => (
                <CommandItem key={m.id} value={`model ${m.id} ${m.category}`} onSelect={switchModel(m.id)} className={itemClass}>
                  <span className={cn("w-4", model !== m.id && "invisible")}>
                    <Check className="h-4 w-4 text-accent" strokeWidth={1.5} />
                  </span>
                  <span className="flex-1 truncate font-mono text-[12.5px]">{m.label}</span>
                  {m.free && <Badge variant="accent">Free</Badge>}
                </CommandItem>
              ))}
            </CommandGroup>

            {conversations.length > 0 && (
              <CommandGroup heading="Recent chats" className={groupClass}>
                {conversations.slice(0, 10).map((c) => (
                  <CommandItem key={c.id} value={`chat ${c.title}`} onSelect={run(() => router.push(`/chat/${c.id}`))} className={itemClass}>
                    <MessageSquare className="h-4 w-4 text-ink-muted" strokeWidth={1.5} />
                    <span className="flex-1 truncate">{c.title}</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
