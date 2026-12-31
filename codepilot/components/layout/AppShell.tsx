"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Menu } from "lucide-react";
import { Sidebar } from "@/components/sidebar/Sidebar";
import { CommandPalette } from "@/components/layout/CommandPalette";
import { ShortcutsHelp } from "@/components/layout/ShortcutsHelp";
import { Onboarding } from "@/components/layout/Onboarding";
import { useChatStore } from "@/lib/client/chat-store";
import { useSettingsStore } from "@/lib/client/settings-store";
import { isTypingTarget } from "@/lib/client/shortcuts";
import { SettingsApplier } from "@/components/layout/SettingsApplier";
import { ToolConfirmModal } from "@/components/agent/ToolConfirmModal";
import { NotificationCenter } from "@/components/notifications/NotificationCenter";
import { installCrashCapture } from "@/lib/telemetry";

/** Global keyboard shortcuts and the palette state live here so any page can open it. */
export function useCommandPalette() {
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = isTypingTarget(e.target);
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (mod && e.key === "/") {
        e.preventDefault();
        setHelp((v) => !v);
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        useChatStore.getState().newChat();
        router.push("/chat");
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        useSettingsStore.getState().toggleSidebar();
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        useSettingsStore.getState().togglePanel("artifacts");
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        useSettingsStore.getState().togglePanel("context");
        return;
      }
      if (e.key === "Escape") {
        // Esc: stop generation, close dialogs. Menus/popovers handle their own Escape.
        const chat = useChatStore.getState();
        if (chat.isStreaming) chat.stop();
        return;
      }
      if (!typing && e.key === "/" && !mod && !e.shiftKey && !e.altKey) {
        const el = document.querySelector<HTMLTextAreaElement>("textarea[aria-label='Message']");
        if (el) {
          e.preventDefault();
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  // Palette actions that need page-level components (rename box, import dialog).
  useEffect(() => {
    const rename = () => {
      const button = document.querySelector<HTMLButtonElement>("header button[title='Rename chat']");
      if (button) button.click();
    };
    const importChat = () => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,.zip,application/json,application/zip";
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return;
        try {
          const id = await useChatStore.getState().importConversation(f);
          if (id) router.push(`/chat/${id}`);
        } catch {
          /* toast raised by the store */
        }
      };
      input.click();
    };
    window.addEventListener("codepilot:rename-chat", rename);
    window.addEventListener("codepilot:import-chat", importChat);
    return () => {
      window.removeEventListener("codepilot:rename-chat", rename);
      window.removeEventListener("codepilot:import-chat", importChat);
    };
  }, [router]);

  return { open, setOpen, help, setHelp };
}

export function AppShell({ children }: { children: ReactNode }) {
  const init = useChatStore((s) => s.init);
  const collapsed = useSettingsStore((s) => s.sidebarCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const palette = useCommandPalette();

  // Apply the persisted local preferences after mount (panel state, sidebar, theme, onboarding flag).
  useEffect(() => {
    void useSettingsStore.persist.rehydrate();
  }, []);

  useEffect(() => {
    void init();
    // Server copy of the settings wins over stale localStorage on first load (server-scoped sections).
    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && useSettingsStore.getState().applyServer(d.settings))
      .catch(() => {});
    return installCrashCapture();
  }, [init]);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-canvas">
      <Sidebar collapsed={collapsed} mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3 md:hidden">
          <button
            type="button"
            aria-label="Open navigation"
            onClick={() => setMobileOpen(true)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-muted hover:bg-surface-subtle hover:text-ink"
          >
            <Menu className="h-[18px] w-[18px]" strokeWidth={1.5} />
          </button>
          <span className="font-serif text-[18px] tracking-[-0.02em]">CodePilot</span>
        </header>
        <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
      <CommandPalette open={palette.open} onOpenChange={palette.setOpen} onShowShortcuts={() => { palette.setHelp(true); }} />
      <ShortcutsHelp open={palette.help} onOpenChange={palette.setHelp} />
      <Onboarding />
      <SettingsApplier />
      <ToolConfirmModal />
      <NotificationCenter />
    </div>
  );
}
