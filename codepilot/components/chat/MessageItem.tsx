"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, RotateCcw, Wrench, X } from "lucide-react";
import { Markdown, artifactIndexMap } from "@/components/markdown/Markdown";
import { StreamingMessage } from "@/components/chat/StreamingMessage";
import { AgentRunView } from "@/components/agent/AgentRunView";
import { MessageActions } from "@/components/chat/MessageActions";
import { EditedIndicator } from "@/components/chat/EditedIndicator";
import { SkillChip } from "@/components/chat/SkillChip";
import { SentFileChip } from "@/components/upload/AttachmentPreview";
import { Button } from "@/components/ui/button";
import type { ChatMessage } from "@/lib/client/chat-store";
import type { SkillRecord } from "@/lib/ai/protocol";
import { getModelMeta } from "@/lib/ai/models";
import { detectArtifacts } from "@/lib/artifacts/detector";
import { formatTokens } from "@/lib/tokens/counter";
import { useSettingsStore } from "@/lib/client/settings-store";

interface Props {
  message: ChatMessage;
  skills: SkillRecord[];
  onRetry: (id: string) => void;
  onEdit: (id: string, content: string) => void;
  onRegenerate: (id: string) => void;
  onDelete: (id: string) => void;
  onQuote: (id: string) => void;
  onSaveAsArtifact: (id: string) => void;
  onOpenArtifact: (path: string) => void;
}

export function MessageItem({ message, skills, onRetry, onEdit, onRegenerate, onDelete, onQuote, onSaveAsArtifact, onOpenArtifact }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const editRef = useRef<HTMLTextAreaElement>(null);

  const used = (message.skills ?? [])
    .map((name) => skills.find((s) => s.name === name) ?? { name, displayName: name, icon: undefined })
    .filter(Boolean);

  useEffect(() => {
    if (editing) {
      editRef.current?.focus();
      editRef.current?.setSelectionRange(draft.length, draft.length);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  // Which fenced blocks of this reply were saved (artifact badge on the code block).
  const artifactsByIndex = useMemo(() => {
    if (message.role !== "assistant" || !message.content) return {};
    const refs = message.artifacts?.map((a) => ({ path: a.path, name: a.name })) ?? [];
    if (refs.length === 0) return {};
    return artifactIndexMap(message.content, refs);
  }, [message.role, message.content, message.artifacts]);
  const hasDetactableCode = useMemo(() => message.role === "assistant" && !message.streaming && detectArtifacts(message.content, { minLines: 1 }).length > 0, [message]);
  const toolCalls = message.toolCalls ?? [];
  const showTimestamps = useSettingsStore((s) => s.settings.appearance.showTimestamps);
  const showTokenCount = useSettingsStore((s) => s.settings.appearance.showTokenCount);
  const showReasoning = useSettingsStore((s) => s.settings.capabilities.reasoningDisplay);
  const [reasoningOpen, setReasoningOpen] = useState(false);

  if (message.role === "user") {
    if (editing) {
      return (
        <div className="flex justify-end">
          <form
            className="w-full max-w-[85%] rounded-card border border-accent/40 bg-surface-subtle p-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) {
                setEditing(false);
                onEdit(message.id, draft);
              }
            }}
          >
            <textarea
              ref={editRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setEditing(false);
                }
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  if (draft.trim()) {
                    setEditing(false);
                    onEdit(message.id, draft);
                  }
                }
              }}
              rows={Math.min(10, draft.split("\n").length + 1)}
              aria-label="Edit message"
              className="block w-full resize-none bg-transparent px-2 py-1 text-[15px] leading-[1.6] text-ink focus:outline-none"
            />
            <div className="flex items-center justify-end gap-2 px-1 pt-1 text-[12px] text-ink-muted">
              <span>Saving re-runs the conversation from here. Later messages are removed.</span>
              <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
                <X className="h-3.5 w-3.5" strokeWidth={1.5} /> Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit" disabled={!draft.trim()}>
                <Check className="h-3.5 w-3.5" strokeWidth={1.5} /> Save and re-run
              </Button>
            </div>
          </form>
        </div>
      );
    }
    return (
      <div className="group flex flex-col items-end">
        <div className="max-w-[85%] rounded-card border border-line bg-surface-subtle px-4 py-2.5">
          {used.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {used.map((s) => (
                <SkillChip key={s.name} name={s.name} icon={"icon" in s ? s.icon : undefined} size="sm" />
              ))}
            </div>
          )}
          <p className="chat-text whitespace-pre-wrap break-words text-ink">{message.content}</p>
          {message.files && message.files.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {message.files.map((f) => (
                <SentFileChip key={f.id} file={f} />
              ))}
            </div>
          )}
          {message.edited && (
            <p className="mt-1.5 text-right">
              <EditedIndicator />
            </p>
          )}
          {message.failed && (
            <div className="mt-2 flex items-center gap-2 border-t border-line pt-2 text-[13px] text-danger">
              <span>Not sent.</span>
              <Button variant="link" size="sm" className="h-auto p-0 text-[13px] text-accent" onClick={() => onRetry(message.id)}>
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} /> Try again
              </Button>
            </div>
          )}
        </div>
        {!message.failed && (
          <MessageActions
            role="user"
            className="mt-1 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
            onCopy={async () => navigator.clipboard.writeText(message.content)}
            onEdit={() => {
              setDraft(message.content);
              setEditing(true);
            }}
            onDelete={() => onDelete(message.id)}
            onQuote={() => onQuote(message.id)}
          />
        )}
      </div>
    );
  }

  const model = message.model ? getModelMeta(message.model) : undefined;
  const tokens = (message.inputTokens ?? 0) + (message.outputTokens ?? 0);

  return (
    <div className="group flex flex-col">
      {used.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[12px] text-ink-muted">
          <span>Applied</span>
          {used.map((s) => (
            <SkillChip key={s.name} name={s.name} icon={"icon" in s ? s.icon : undefined} size="sm" />
          ))}
        </div>
      )}
      {message.agent && (
        <div className="mb-3">
          <AgentRunView run={message.agent} streaming={Boolean(message.streaming)} />
        </div>
      )}
      {showReasoning && message.reasoning && (
        <div className="mb-2 rounded-[8px] border border-line/70 bg-surface-subtle/60 px-2.5 py-1.5">
          <button type="button" onClick={() => setReasoningOpen((v) => !v)} aria-expanded={reasoningOpen} className="flex w-full items-center gap-1.5 text-[12.5px] text-ink-muted hover:text-ink">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" /> Thinking{message.streaming && !message.content ? "" : ` · ${message.reasoning.split(/\s+/).length} words`}
            <span className="ml-auto">{reasoningOpen ? "Hide" : "Show"}</span>
          </button>
          {reasoningOpen && <p className="mt-1.5 whitespace-pre-wrap font-serif text-[14px] italic leading-relaxed text-ink-muted">{message.reasoning}</p>}
        </div>
      )}
      {!message.agent && toolCalls.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Tools used">
          {toolCalls.map((t, i) => (
            <span key={t.id || i} className="inline-flex items-center gap-1 rounded-[6px] border border-line bg-surface-subtle px-1.5 py-px font-mono text-[11px] text-ink-muted" title={t.result}>
              <Wrench className="h-3 w-3" strokeWidth={1.5} /> {t.name}
            </span>
          ))}
        </div>
      )}
      {message.content ? (
        message.streaming ? (
          <StreamingMessage content={message.content} artifactsByIndex={artifactsByIndex} onOpenArtifact={onOpenArtifact} />
        ) : (
          <Markdown content={message.content} artifactsByIndex={artifactsByIndex} onOpenArtifact={onOpenArtifact} />
        )
      ) : message.streaming ? (
        <ThinkingIndicator />
      ) : null}
      {message.error && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-[8px] border border-danger/30 bg-danger/10 px-3 py-2 text-[13.5px] text-danger">
          <span className="min-w-0 flex-1">{message.error}</span>
          {message.content && <span className="text-[12px] text-ink-muted">Partial answer kept.</span>}
          <Button variant="link" size="sm" className="h-auto p-0 text-[13px] text-accent" onClick={() => onRegenerate(message.id)}>
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} /> Try again
          </Button>
        </div>
      )}
      {!message.streaming && (message.content || message.error) && (
        <div className="flex flex-wrap items-center gap-2">
          <MessageActions
            role="assistant"
            className="mt-1 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
            onCopy={async () => navigator.clipboard.writeText(message.content)}
            onRegenerate={() => onRegenerate(message.id)}
            onDelete={() => onDelete(message.id)}
            onQuote={() => onQuote(message.id)}
            onSaveAsArtifact={hasDetactableCode && !message.artifacts?.length ? () => onSaveAsArtifact(message.id) : undefined}
          />
          <span className="mt-1 flex items-center gap-2 font-mono text-[11.5px] text-ink-muted">
            {showTimestamps && message.createdAt && <span title={new Date(message.createdAt).toLocaleString()}>{new Date(message.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span>}
            {model && <span>{model.label}</span>}
            {showTokenCount && tokens > 0 && (
              <span title={`${message.inputTokens ?? 0} input, ${message.outputTokens ?? 0} output tokens`}>
                {formatTokens(message.inputTokens ?? 0)} in / {formatTokens(message.outputTokens ?? 0)} out
              </span>
            )}
          </span>
        </div>
      )}
    </div>
  );
}

function ThinkingIndicator() {
  return (
    <p className="flex items-center gap-2 text-[14px] text-ink-muted" aria-live="polite">
      <ThinkingDots />
      <span>Thinking</span>
    </p>
  );
}

function ThinkingDots() {
  return (
    <span className="inline-flex items-center gap-[3px]" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-[5px] w-[5px] rounded-full bg-ink-muted" style={{ animation: `thinking 1.2s ${i * 0.15}s ease-in-out infinite` }} />
      ))}
      <style>{`@keyframes thinking { 0%, 80%, 100% { opacity: 0.25; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-2px); } }`}</style>
    </span>
  );
}
