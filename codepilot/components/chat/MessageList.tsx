"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronUp, ScrollText } from "lucide-react";
import { MessageItem } from "@/components/chat/MessageItem";
import { EmptyState } from "@/components/chat/EmptyState";
import { useChatStore, type ChatMessage } from "@/lib/client/chat-store";
import { useSettingsStore } from "@/lib/client/settings-store";
import type { SkillRecord } from "@/lib/ai/protocol";

/** Above this many messages the list is virtualised (spec 6.9). */
export const VIRTUALIZE_THRESHOLD = 50;

interface Props {
  messages: ChatMessage[];
  skills: SkillRecord[];
}

export function MessageList({ messages, skills }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const retryMessage = useChatStore((s) => s.retryMessage);
  const editMessage = useChatStore((s) => s.editMessage);
  const regenerate = useChatStore((s) => s.regenerate);
  const deleteMessage = useChatStore((s) => s.deleteMessage);
  const requestInsert = useChatStore((s) => s.requestInsert);
  const saveArtifact = useChatStore((s) => s.saveArtifactFromMessage);
  const setPanel = useSettingsStore((s) => s.setPanel);
  const summarized = useChatStore((s) => s.summarized);
  const summaryText = useChatStore((s) => s.summaryText);
  const [showHidden, setShowHidden] = useState(false);

  const hidden = useMemo(() => messages.filter((m) => m.hidden), [messages]);
  const visible = useMemo(() => (showHidden ? messages : messages.filter((m) => !m.hidden)), [messages, showHidden]);
  const virtualize = visible.length > VIRTUALIZE_THRESHOLD;
  const lastContent = messages.length ? messages[messages.length - 1].content : "";
  const lastIsStreaming = messages.length ? messages[messages.length - 1].streaming : false;

  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => containerRef.current,
    estimateSize: () => 160,
    overscan: 6,
    enabled: virtualize,
  });

  // Follow the stream only while the user is already at the bottom; scrolling up pauses following.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !stickToBottom.current) return;
    if (virtualize) {
      virtualizer.scrollToIndex(visible.length - 1, { align: "end" });
      return;
    }
    el.scrollTop = el.scrollHeight;
  }, [messages.length, lastContent, visible.length, virtualize, virtualizer]);

  const onScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
  };

  const openArtifact = (path: string) => {
    setPanel({ open: true, tab: "artifacts" });
    window.dispatchEvent(new CustomEvent("codepilot:open-artifact", { detail: path }));
  };

  const render = (m: ChatMessage, style?: React.CSSProperties, ref?: React.Ref<HTMLDivElement>) => (
    <div key={m.id} ref={ref} style={style} data-index={m.id}>
      <MessageItem
        message={m}
        skills={skills}
        onRetry={retryMessage}
        onEdit={editMessage}
        onRegenerate={regenerate}
        onDelete={deleteMessage}
        onQuote={(id) => {
          const msg = messages.find((x) => x.id === id);
          if (msg) requestInsert(`> ${msg.content.replace(/\n/g, "\n> ").slice(0, 600)}\n\n`);
        }}
        onSaveAsArtifact={saveArtifact}
        onOpenArtifact={openArtifact}
      />
    </div>
  );

  if (messages.length === 0) return <EmptyState />;

  return (
    <div ref={containerRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
      <div className="message-list mx-auto flex w-full max-w-[var(--chat-max-width,768px)] flex-col gap-6 px-5 pb-6 pt-6 md:px-6">
        {summarized && summaryText && (
          <div className="rounded-card border border-line bg-surface-subtle px-4 py-3">
            <button type="button" onClick={() => setShowHidden((v) => !v)} aria-expanded={showHidden} className="flex w-full items-center gap-2 text-left text-[13.5px] font-medium text-ink">
              <ScrollText className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.5} />
              <span className="flex-1">Conversation summarized{hidden.length ? ` · ${hidden.length} earlier message${hidden.length === 1 ? "" : "s"} folded in` : ""}</span>
              {showHidden ? <ChevronUp className="h-4 w-4 text-ink-muted" strokeWidth={1.5} /> : <ChevronDown className="h-4 w-4 text-ink-muted" strokeWidth={1.5} />}
            </button>
            {showHidden && <p className="mt-2 whitespace-pre-wrap text-[13.5px] leading-relaxed text-ink-muted">{summaryText}</p>}
          </div>
        )}
        {virtualize ? (
          <div style={{ height: `${virtualizer.getTotalSize()}px`, position: "relative" }}>
            {virtualizer.getVirtualItems().map((item) => {
              const m = visible[item.index];
              return render(m, { position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${item.start}px)` }, virtualizer.measureElement as never);
            })}
          </div>
        ) : (
          visible.map((m) => render(m))
        )}
        {lastIsStreaming && <div className="h-px" aria-hidden="true" />}
      </div>
    </div>
  );
}
