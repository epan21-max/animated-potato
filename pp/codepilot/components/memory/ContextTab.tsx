"use client";

import { useEffect, useState } from "react";
import { ScrollText, Sparkles } from "lucide-react";
import { useChatStore } from "@/lib/client/chat-store";
import { Button } from "@/components/ui/button";
import { SkillIcon } from "@/components/skills/SkillIcon";
import { cn } from "@/lib/utils";
import { formatTokens } from "@/lib/tokens/counter";

interface ContextData {
  systemPrompt: string;
  skills: { name: string; displayName: string; icon: string; source: string }[];
  tokens: { system: number; summary: number; history: number; prompt: number; contextWindow: number; percent: number; warnPercent: number };
  summarized: boolean;
}

/** System prompt (base + skills), active skill chips and the context usage bar. */
export function ContextTab() {
  const conversationId = useChatStore((s) => s.conversationId);
  const summarize = useChatStore((s) => s.summarize);
  const skills = useChatStore((s) => s.skills);
  const [data, setData] = useState<ContextData | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  const messageCount = useChatStore((s) => s.messages.length);

  useEffect(() => {
    setData(null);
    if (!conversationId) return;
    let alive = true;
    fetch(`/api/conversations/${conversationId}/context`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && setData(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [conversationId, messageCount]);

  if (!conversationId) {
    return <EmptyLine text="Send a message to see the system prompt and context usage for this chat." />;
  }
  if (!data) return <p className="px-4 py-6 text-[12.5px] text-ink-muted">Measuring context</p>;

  const t = data.tokens;
  const over = t.percent >= t.warnPercent;
  // Skills active in this chat = those used so far (server) + enabled ones the user picked in the picker.
  const chips = data.skills.length ? data.skills : skills.filter((s) => s.enabled && s.autoInvoke).slice(0, 6).map((s) => ({ name: s.name, displayName: s.displayName, icon: s.icon, source: s.source }));
  const chipEls = chips.map((s) => (
    <span key={s.name} className="inline-flex items-center gap-1.5 rounded-[6px] border border-accent/30 bg-accent-soft px-1.5 py-0.5 font-mono text-[11.5px] text-ink">
      <SkillIcon icon={s.icon} className="h-3 w-3 text-accent" />/{s.name}
    </span>
  ));

  return (
    <div className="flex flex-col gap-4 overflow-y-auto px-4 py-4">
      <section>
        <h3 className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">Context usage</h3>
        <div className="mt-2 flex items-baseline justify-between text-[13px]">
          <span className="text-ink">{formatTokens(t.prompt)} / {formatTokens(t.contextWindow)} tokens</span>
          <span className={cn("font-mono", over ? "text-warning" : "text-ink-muted")}>{t.percent}%</span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-[4px] bg-surface-subtle" role="progressbar" aria-valuemin={0} aria-valuemax={t.contextWindow} aria-valuenow={t.prompt}>
          <div className={cn("h-full rounded-[4px] transition-[width] duration-250 ease-standard", over ? "bg-warning" : "bg-accent")} style={{ width: `${Math.min(100, t.percent)}%` }} />
        </div>
        <p className="mt-1.5 text-[12px] text-ink-muted">
          system {formatTokens(t.system)} · history {formatTokens(t.history)}
          {t.summary > 0 && ` · summary ${formatTokens(t.summary)}`}
        </p>
        {over && <p className="mt-2 rounded-[6px] border border-warning/30 bg-warning/10 px-2 py-1.5 text-[12px] text-warning">The context is {t.percent}% full. Summarize to free room for the next replies.</p>}
        <div className="mt-2 flex items-center gap-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setBusy(true); void summarize().finally(() => setBusy(false)); }}>
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.5} /> {data.summarized ? "Summarize again" : "Summarize conversation"}
          </Button>
          <span className="text-[11.5px] text-ink-muted">Keeps the last 5 messages; earlier ones are folded into a summary.</span>
        </div>
      </section>

      <section>
        <h3 className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">Skills in this chat</h3>
        {chips.length === 0 ? (
          <p className="mt-2 text-[12.5px] text-ink-muted">No skills enabled. Type / to pick one, or open Skills to manage.</p>
        ) : data.skills.length === 0 ? (
          <>
            <p className="mt-2 text-[12.5px] text-ink-muted">No skill has been used yet. These can match automatically:</p>
            <div className="mt-2 flex flex-wrap gap-1.5">{chipEls}</div>
          </>
        ) : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {chips.map((s) => (
              <span key={s.name} className="inline-flex items-center gap-1.5 rounded-[6px] border border-accent/30 bg-accent-soft px-1.5 py-0.5 font-mono text-[11.5px] text-ink">
                <SkillIcon icon={s.icon} className="h-3 w-3 text-accent" />/{s.name}
              </span>
            ))}
          </div>
        )}
      </section>

      <section>
        <button type="button" onClick={() => setShowPrompt((v) => !v)} aria-expanded={showPrompt} className="flex w-full items-center gap-2 text-left">
          <ScrollText className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />
          <h3 className="flex-1 text-[12px] font-medium uppercase tracking-wide text-ink-muted">System prompt</h3>
          <span className="text-[11.5px] text-ink-muted">{showPrompt ? "Hide" : "Show"}</span>
        </button>
        {showPrompt && <pre className="mt-2 max-h-[420px] overflow-auto whitespace-pre-wrap rounded-[8px] border border-line bg-surface-subtle p-3 font-mono text-[11.5px] leading-[1.6] text-ink">{data.systemPrompt}</pre>}
      </section>
    </div>
  );
}

export function EmptyLine({ text }: { text: string }) {
  return <p className="px-4 py-6 text-[12.5px] leading-relaxed text-ink-muted">{text}</p>;
}
