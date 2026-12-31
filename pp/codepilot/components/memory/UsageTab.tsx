"use client";

import { useEffect, useState } from "react";
import { useChatStore } from "@/lib/client/chat-store";
import { formatSeconds } from "@/lib/utils";
import { formatTokens } from "@/lib/tokens/counter";
import { EmptyLine } from "@/components/memory/ContextTab";

interface UsageData {
  messages: { id: string; role: string; tokens: number; output: number; model: string | null }[];
  totals: { input: number; output: number; byModel: { model: string; input: number; output: number; messages: number }[] };
  rateLimit: { count: number; limit: number; remaining: number; retryAfterMs: number };
}

/** Token totals, per-message breakdown and the live rate-limit window. */
export function UsageTab() {
  const conversationId = useChatStore((s) => s.conversationId);
  const rateLimit = useChatStore((s) => s.rateLimit);
  const messageCount = useChatStore((s) => s.messages.length);
  const [data, setData] = useState<UsageData | null>(null);

  useEffect(() => {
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

  if (!conversationId) return <EmptyLine text="Token usage appears after the first reply in a chat." />;
  if (!data) return <p className="px-4 py-6 text-[12.5px] text-ink-muted">Measuring</p>;

  const rl = data.rateLimit ?? rateLimit;
  const pct = Math.min(100, (rl.count / rl.limit) * 100);

  return (
    <div className="flex flex-col gap-4 overflow-y-auto px-4 py-4">
      <section className="grid grid-cols-3 gap-2">
        <Stat label="Input" value={formatTokens(data.totals.input)} />
        <Stat label="Output" value={formatTokens(data.totals.output)} />
        <Stat label="Total" value={formatTokens(data.totals.input + data.totals.output)} />
      </section>
      <p className="text-[11.5px] text-ink-muted">Counts are estimated with the cl100k tokenizer unless the router returned a usage object. No pricing information is available for this router.</p>

      {data.totals.byModel.length > 0 && (
        <section>
          <h3 className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">By model</h3>
          <ul className="mt-2 space-y-1">
            {data.totals.byModel.map((m) => (
              <li key={m.model} className="flex items-center justify-between gap-2 text-[12.5px]">
                <span className="truncate font-mono text-ink">{m.model.replace(/^ryna\//, "")}</span>
                <span className="shrink-0 text-ink-muted">{formatTokens(m.input + m.output)} tok · {m.messages} msg</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3 className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">Rate limit</h3>
        <div className="mt-1.5 flex items-baseline justify-between text-[12.5px]">
          <span className="text-ink">{rl.count} / {rl.limit} requests this minute</span>
          {rl.remaining === 0 && rl.count >= rl.limit && <span className="text-warning">resets in {formatSeconds(rl.retryAfterMs)}</span>}
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-[4px] bg-surface-subtle" role="progressbar" aria-valuemin={0} aria-valuemax={rl.limit} aria-valuenow={rl.count}>
          <div className="h-full rounded-[4px] bg-accent" style={{ width: `${pct}%` }} />
        </div>
      </section>

      <section>
        <h3 className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">Per message</h3>
        <ul className="mt-2 max-h-[360px] space-y-1 overflow-y-auto">
          {data.messages.map((m, i) => (
            <li key={m.id} className="grid grid-cols-[16px_1fr_auto] items-center gap-2 text-[12px]">
              <span className="text-ink-muted">{i + 1}</span>
              <span className="truncate text-ink">{m.role === "user" ? "You" : (m.model ?? "CodePilot").replace(/^ryna\//, "")}</span>
              <span className="font-mono text-ink-muted">{formatTokens(m.tokens)} in{m.role === "assistant" ? ` · ${formatTokens(m.output)} out` : ""}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[8px] border border-line bg-surface-subtle px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="font-mono text-[16px] text-ink">{value}</p>
    </div>
  );
}
