"use client";

import { useEffect, useMemo, useState } from "react";
import { Bot, ChevronDown, ChevronUp, Square, AlertTriangle } from "lucide-react";
import { AgentStepCard } from "@/components/agent/AgentStepCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useChatStore } from "@/lib/client/chat-store";
import { useSettingsStore } from "@/lib/settings/store";
import { TOOL_CATEGORY } from "@/lib/agent/catalog";
import { formatTokens } from "@/lib/tokens/counter";
import type { AgentRunState } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

/**
 * Wrapper for an assistant message produced by the agent: a status header
 * (steps, duration, tokens), the timeline of tool calls, and (optionally) the
 * reasoning trace. While running it offers Cancel.
 */
export function AgentRunView({ run, streaming }: { run: AgentRunState; streaming: boolean }) {
  const stop = useChatStore((s) => s.stop);
  const showTrace = useSettingsStore((s) => s.settings.advanced.experimental.showTrace);
  const [traceOpen, setTraceOpen] = useState(false);
  const toolCalls = useMemo(() => run.steps.filter((s) => !s.id.startsWith("confirm-")), [run.steps]);
  const done = toolCalls.filter((s) => s.type === "tool_done").length;
  const failed = toolCalls.filter((s) => s.type === "tool_error" || s.type === "blocked").length;
  const durationMs = (run.finishedAt ? new Date(run.finishedAt).getTime() : Date.now()) - new Date(run.startedAt).getTime();
  const duration = durationMs < 1000 ? `${durationMs}ms` : durationMs < 60_000 ? `${(durationMs / 1000).toFixed(durationMs < 10_000 ? 1 : 0)}s` : `${Math.floor(durationMs / 60_000)}m ${Math.round((durationMs % 60_000) / 1000)}s`;
  const current = [...run.steps].reverse().find((s) => s.type === "tool_start" || s.type === "awaiting_confirmation");
  const status = run.status;

  useEffect(() => {
    if (status !== "running") setTraceOpen(false);
  }, [status]);

  return (
    <div className={cn("rounded-card border bg-surface", status === "error" ? "border-danger/40" : status === "aborted" ? "border-warning/40" : "border-line")} data-testid="agent-run" data-run-status={status}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line/70 px-3 py-2">
        <Bot className={cn("h-4 w-4", status === "running" ? "text-accent" : "text-ink-muted")} strokeWidth={1.5} />
        <span className="text-[13.5px] font-medium text-ink">{status === "running" ? "Agent running" : "Agent"}</span>
        <span className="font-mono text-[12px] text-ink-muted">
          {toolCalls.length} step{toolCalls.length === 1 ? "" : "s"} · {duration} · {formatTokens(run.tokensUsed)} tokens
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          {run.model && <span className="hidden font-mono text-[11.5px] text-ink-muted sm:inline">{run.model.replace(/^ryna\//, "")}</span>}
          {status === "done" && run.stopped === "max_steps" && <Badge variant="warning">Stopped at the step limit</Badge>}
          {status === "done" && run.stopped === "token_budget" && <Badge variant="warning">Token budget reached</Badge>}
          {status === "done" && run.stopped === "timeout" && <Badge variant="warning">Timed out</Badge>}
          {status === "done" && !run.stopped && <Badge variant="success">Done</Badge>}
          {status === "aborted" && <Badge variant="warning">Cancelled</Badge>}
          {status === "error" && <Badge variant="danger">Failed</Badge>}
          {status === "running" && (
            <Button variant="secondary" size="sm" className="h-7 text-[12.5px]" onClick={stop} aria-label="Cancel the agent run">
              <Square className="h-3 w-3 fill-current" strokeWidth={1.5} /> Cancel
            </Button>
          )}
        </span>
      </div>

      {current && status === "running" && (
        <p className="flex items-center gap-2 border-b border-line/50 px-3 py-1.5 text-[12.5px] text-ink-muted" aria-live="polite">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden="true" />
          {current.type === "awaiting_confirmation" ? `Waiting for your approval of ${current.tool}` : `Running ${current.tool}`}
        </p>
      )}

      {toolCalls.length > 0 ? (
        <ol className="flex flex-col gap-1 px-2 py-2">
          {toolCalls.map((s, i) => (
            <AgentStepCard key={s.id} step={s} category={TOOL_CATEGORY[s.tool] ?? "system"} isLast={i === toolCalls.length - 1} />
          ))}
        </ol>
      ) : status === "running" ? (
        <p className="flex items-center gap-2 px-3 py-2 text-[13px] text-ink-muted">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden="true" /> Thinking
        </p>
      ) : null}

      {failed > 0 && status !== "running" && (
        <p className="flex items-center gap-1.5 border-t border-line/50 px-3 py-1.5 text-[12.5px] text-ink-muted">
          <AlertTriangle className="h-3.5 w-3.5 text-danger" strokeWidth={1.5} /> {failed} tool call{failed === 1 ? "" : "s"} failed; the agent saw the error{failed === 1 ? "" : "s"} and continued.
        </p>
      )}
      {run.error && <p className="border-t border-line/50 px-3 py-2 text-[13px] text-danger">{run.error}</p>}

      {showTrace && run.trace && run.trace.length > 0 && status !== "running" && (
        <div className="border-t border-line/70">
          <button type="button" onClick={() => setTraceOpen((v) => !v)} aria-expanded={traceOpen} className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[12.5px] text-ink-muted hover:text-ink">
            {traceOpen ? <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.5} /> : <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} />} Reasoning trace · {run.trace.length} message{run.trace.length === 1 ? "" : "s"}
          </button>
          {traceOpen && (
            <ol className="space-y-1.5 px-3 pb-2">
              {run.trace.map((t, i) => (
                <li key={i} className="rounded-[6px] border border-line bg-surface-subtle/60 px-2 py-1.5 text-[12px]">
                  <span className="mb-0.5 block text-[11px] font-medium uppercase tracking-wide text-ink-muted">{t.role}{t.toolCalls?.length ? ` → ${t.toolCalls.map((c) => c.name).join(", ")}` : ""}</span>
                  {t.reasoning && <p className="mb-1 whitespace-pre-wrap font-serif italic text-ink-muted">{t.reasoning}</p>}
                  <p className="whitespace-pre-wrap break-words text-ink">{t.content || "(no content)"}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
