"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LayoutGrid, PanelLeft, Plus, Search, Settings, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { ConversationItem } from "@/components/sidebar/ConversationItem";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { useChatStore } from "@/lib/client/chat-store";
import { useSettingsStore } from "@/lib/client/settings-store";
import { DAY_BUCKET_LABELS, cn, dayBucket, fuzzyScore } from "@/lib/utils";

type DayBucket = ReturnType<typeof dayBucket>;
const GROUP_ORDER: DayBucket[] = ["today", "yesterday", "week", "older"];

export function Sidebar({ collapsed, mobileOpen, onMobileClose }: { collapsed: boolean; mobileOpen: boolean; onMobileClose: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const conversations = useChatStore((s) => s.conversations);
  const currentId = useChatStore((s) => s.conversationId);
  const newChat = useChatStore((s) => s.newChat);
  const toggleSidebar = useSettingsStore((s) => s.toggleSidebar);
  const [query, setQuery] = useState("");
  const importConversation = useChatStore((s) => s.importConversation);

  const q = query.trim();
  // Fuzzy title search: subsequence match with a bonus for word starts.
  const filtered = q
    ? conversations
        .map((c) => ({ c, score: fuzzyScore(q, c.title) ?? (fuzzyScore(q, c.id.slice(-6)) !== null ? -5 : null) }))
        .filter((x): x is { c: typeof conversations[number]; score: number } => x.score !== null)
        .sort((a, b) => (b.c.pinned ? 1 : 0) - (a.c.pinned ? 1 : 0) || b.score - a.score)
        .map((x) => x.c)
    : conversations;
  const pinnedItems = filtered.filter((c) => c.pinned);
  const rest = filtered.filter((c) => !c.pinned);
  const groups = [
    ...(pinnedItems.length ? [{ bucket: "today" as DayBucket, items: pinnedItems, label: "Pinned" }] : []),
    ...GROUP_ORDER.map((bucket) => ({ bucket, items: rest.filter((c) => dayBucket(c.updatedAt) === bucket) })).filter((g) => g.items.length > 0),
  ];

  const goNewChat = () => {
    onMobileClose();
    newChat();
    router.push("/chat");
  };

  return (
    <>
      {mobileOpen && <div className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={onMobileClose} aria-hidden="true" />}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[var(--sidebar-width,260px)] shrink-0 flex-col border-r border-line bg-canvas shadow-modal transition-transform duration-250 ease-standard md:static md:z-auto md:translate-x-0 md:shadow-none",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
          collapsed && "md:hidden",
        )}
        aria-label="Conversations"
      >
        <div className="flex h-12 shrink-0 items-center justify-between pl-4 pr-2">
          <Link href="/chat" className="font-serif text-[20px] tracking-[-0.02em] text-ink" onClick={onMobileClose}>
            CodePilot
          </Link>
          <button
            type="button"
            aria-label="Hide sidebar"
            onClick={() => toggleSidebar(true)}
            className="hidden h-8 w-8 items-center justify-center rounded-[6px] text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink md:inline-flex"
          >
            <PanelLeft className="h-4 w-4" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={onMobileClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-muted hover:bg-surface-subtle hover:text-ink md:hidden"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="shrink-0 space-y-2 px-3 pb-1 pt-1">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={goNewChat}
              className="flex h-9 flex-1 items-center justify-start gap-2 rounded-button border border-line bg-surface px-3 text-[14px] font-medium text-ink transition-colors duration-150 hover:border-ink/20 hover:bg-surface-subtle"
            >
              <Plus className="h-4 w-4" strokeWidth={1.5} /> New chat
            </button>
            <button
              type="button"
              aria-label="Import a chat from JSON or ZIP"
              title="Import chat"
              onClick={() => {
                const input = document.createElement("input");
                input.type = "file";
                input.accept = ".json,.zip,application/json,application/zip";
                input.onchange = async () => {
                  const f = input.files?.[0];
                  if (!f) return;
                  try {
                    const id = await importConversation(f);
                    if (id) router.push(`/chat/${id}`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Import failed.");
                  }
                };
                input.click();
              }}
              className="flex h-9 w-9 items-center justify-center rounded-button border border-line bg-surface text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink"
            >
              <Upload className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
          <label className="relative block">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" strokeWidth={1.5} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
              onKeyDown={(e) => {
                if (e.key === "Enter" && filtered[0]) {
                  router.push(`/chat/${filtered[0].id}`);
                  onMobileClose();
                }
              }}
              className="h-9 w-full rounded-button border border-transparent bg-transparent pl-8 pr-3 text-[14px] text-ink placeholder:text-ink-muted/70 transition-colors duration-150 focus:border-line focus:bg-surface focus:outline-none"
            />
          </label>
        </div>

        <nav className="shrink-0 px-3 pt-1" aria-label="Main">
          <NavItem href="/skills" active={pathname.startsWith("/skills")} icon={LayoutGrid} label="Skills" onClick={onMobileClose} />
          <NavItem href="/settings" active={pathname.startsWith("/settings")} icon={Settings} label="Settings" onClick={onMobileClose} />
        </nav>

        <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {groups.length === 0 ? (
            <div className="px-3 pt-6">
              <p className="text-[13px] leading-relaxed text-ink-muted">{q ? "No chats match that search." : "Start a new chat to begin. Skills and artifacts are available once you send a message."}</p>
              {!q && (
                <button type="button" onClick={goNewChat} className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-button bg-ink px-3 text-[13px] font-medium text-canvas hover:bg-ink/85">
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.5} /> New chat
                </button>
              )}
            </div>
          ) : (
            groups.map((g) => (
              <div key={g.bucket} className="mb-3">
                <p className="px-3 pb-1 pt-2 text-[12px] font-medium text-ink-muted">{("label" in g ? (g as { label?: string }).label : null) ?? DAY_BUCKET_LABELS[g.bucket]}</p>
                <div className="space-y-0.5">
                  {g.items.map((c) => (
                    <ConversationItem
                      key={c.id}
                      id={c.id}
                      title={c.title}
                      pinned={c.pinned}
                      active={c.id === currentId && pathname.startsWith("/chat")}
                      onNavigate={() => {
                        onMobileClose();
                        router.push(`/chat/${c.id}`);
                      }}
                    />
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="shrink-0 border-t border-line px-3 py-3">
          <ThemeToggle className="w-full justify-center" />
        </div>
      </aside>
    </>
  );
}

function NavItem({ href, active, icon: Icon, label, onClick }: { href: string; active: boolean; icon: typeof Settings; label: string; onClick: () => void }) {
  return (
    <Link
      href={href}
      onClick={onClick}
      className={cn("flex h-9 items-center gap-2.5 rounded-[8px] px-3 text-[14px] transition-colors duration-150", active ? "bg-surface-subtle text-ink" : "text-ink-muted hover:bg-surface-subtle/70 hover:text-ink")}
    >
      <Icon className="h-4 w-4" strokeWidth={1.5} /> {label}
    </Link>
  );
}
