"use client";

import { useEffect } from "react";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { MessageList } from "@/components/chat/MessageList";
import { ChatInput } from "@/components/chat/ChatInput";
import { FileDropZone } from "@/components/upload/FileDropZone";
import { MemoryPanel } from "@/components/memory/MemoryPanel";
import { OfflineIndicator } from "@/components/layout/OfflineIndicator";
import { useChatStore } from "@/lib/client/chat-store";

/** One component backs /chat (new) and /chat/[id] (existing); `conversationId` decides which. */
export function ChatArea({ conversationId }: { conversationId?: string }) {
  const openConversation = useChatStore((s) => s.openConversation);
  const newChat = useChatStore((s) => s.newChat);
  const messages = useChatStore((s) => s.messages);
  const skills = useChatStore((s) => s.skills);

  useEffect(() => {
    if (conversationId) void openConversation(conversationId);
    else newChat();
    // Only re-run when the URL changes, not when store actions are re-created.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // The app shell stacks its children vertically; chat + panel need a horizontal row.
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <FileDropZone className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <main className="flex min-h-0 flex-1 flex-col">
          <ChatHeader />
          <MessageList messages={messages} skills={skills} />
          <ChatInput />
          <OfflineIndicator />
        </main>
      </FileDropZone>
      <MemoryPanel />
    </div>
  );
}
