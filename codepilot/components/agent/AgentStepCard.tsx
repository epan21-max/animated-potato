"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Bot, Check, ChevronDown, ChevronRight, Clock, ExternalLink, FileCode2, FilePen, FolderTree, Globe, Loader2, Search, ShieldCheck, Terminal, Trash2, Wrench, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { TOOL_LABELS } from "@/lib/agent/agent-store";
import type { AgentStep, ToolCategory } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

export const CATEGORY_ICON: Record<ToolCategory | "dangerous", typeof Wrench> = {
  skill: Bot,
  browser: Globe,
  build: FileCode2,
  file: FolderTree,
  system: Terminal,
  dangerous: AlertTriangle,
};

/** One tool call in the run timeline: icon, name, status, duration and a collapsible args/result pair. */
export function AgentStepCard({ step, category, isLast }: { step: AgentStep; category: ToolCategory; isLast: boolean }) {
  const [open, setOpen] = useState(false);
  const status = step.type;
  const Icon = CATEGORY_ICON[category] ?? Wrench;
  const running = status === "tool_start" || status === "awaiting_confirmation";
  const failed = status === "tool_error" || status === "rejected" || status === "blocked";
  const argsText = JSON.stringify(step.args ?? {}, null, 2);
  const resultText = step.result !== undefined ? (typeof step.result === "string" ? step.result : JSON.stringify(step.result, null, 2)) : step.error ?? "";
  // Default-collapsed; open automatically when something needs attention.
  useEffect(() => {
    if (failed && status !== "rejected") setOpen(true);
  }, [failed, status]);

  const label = TOOL_LABELS[step.tool] ?? step.tool;
  const summary = summarize(step);
  // A tool that reports ok:false with a suggestion did its job within a limit (e.g. the site forbids embedding).
  const limited = status === "tool_error" && Boolean((step.result as { suggestion?: unknown } | undefined)?.suggestion);

  return (
    <li className="relative pl-7" data-testid={`agent-step-${step.tool}`} data-status={status}>
      {!isLast && <span className="absolute left-[11px] top-7 h-[calc(100%-14px)] w-px bg-line" aria-hidden="true" />}
      <span className={cn("absolute left-0 top-0.5 flex h-6 w-6 items-center justify-center rounded-full border", running ? "border-accent/40 bg-accent-soft text-accent" : failed ? "border-danger/40 bg-danger/10 text-danger" : status === "confirmed" ? "border-line bg-surface-subtle text-ink-muted" : "border-line bg-surface text-ink-muted")} aria-hidden="true">
        {running ? <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.5} /> : failed ? <X className="h-3 w-3" strokeWidth={1.5} /> : status === "confirmed" ? <ShieldCheck className="h-3 w-3" strokeWidth={1.5} /> : <Check className="h-3 w-3" strokeWidth={1.5} />}
      </span>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={cn("group flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-[6px] px-2 py-1 text-left transition-colors duration-150 hover:bg-surface-subtle", failed && "hover:bg-danger/5")}>
        {open ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-muted" strokeWidth={1.5} /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" strokeWidth={1.5} />}
        <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" strokeWidth={1.5} />
        <span className="font-mono text-[13px] text-ink">{step.tool}</span>
        <span className="text-[12.5px] text-ink-muted">· {label}</span>
        <span className="ml-auto flex items-center gap-1.5">
          {status === "awaiting_confirmation" && (
            <Badge variant="warning" className="animate-pulse">
              <AlertTriangle className="h-3 w-3" strokeWidth={1.5} /> Waiting for you
            </Badge>
          )}
          {status === "tool_start" && (
            <Badge variant="accent" className="animate-pulse">
              Running
            </Badge>
          )}
          {status === "tool_done" && step.duration !== undefined && (
            <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-ink-muted">
              <Clock className="h-3 w-3" strokeWidth={1.5} /> {step.duration < 1000 ? `${step.duration}ms` : `${(step.duration / 1000).toFixed(1)}s`}
            </span>
          )}
          {(status === "tool_error" || status === "rejected" || status === "blocked") && (
            <Badge variant={limited ? "warning" : "danger"}>{status === "rejected" ? "Rejected" : status === "blocked" ? "Blocked" : limited ? "Limited" : "Failed"}</Badge>
          )}
          {status === "confirmed" && <Badge variant="success">Approved</Badge>}
        </span>
      </button>
      {summary && !open && status === "tool_done" && <p className="ml-7 -mt-0.5 truncate pr-2 text-[12.5px] text-ink-muted">{summary}</p>}
      {(status === "tool_error" || status === "rejected" || status === "blocked") && step.error && !open && <p className="ml-7 -mt-0.5 pr-2 text-[12.5px] text-danger">{step.reason && status === "rejected" ? step.reason : step.error}</p>}
      {open && (
        <div className="ml-7 mt-1 space-y-1.5 pb-1 pr-2">
          {status === "awaiting_confirmation" && step.reason && <p className="text-[12.5px] text-warning">{step.reason}</p>}
          <Detail label="Arguments" body={argsText} />
          {(resultText || status === "rejected") && (
            <Detail
              label={status === "rejected" ? "Outcome" : status === "tool_error" || status === "blocked" ? "Error" : "Result"}
              body={resultText || step.reason || "User rejected"}
              tone={failed ? "danger" : "default"}
            />
          )}
        </div>
      )}
    </li>
  );
}

function Detail({ label, body, tone }: { label: string; body: string; tone?: "danger" | "default" }) {
  const [expanded, setExpanded] = useState(false);
  const long = body.length > 600;
  return (
    <div className="rounded-[6px] border border-line bg-surface-subtle/60">
      <div className="flex items-center justify-between px-2 py-1">
        <span className="text-[11.5px] font-medium uppercase tracking-wide text-ink-muted">{label}</span>
        {long && (
          <button type="button" onClick={() => setExpanded((v) => !v)} className="text-[11.5px] text-accent hover:underline">
            {expanded ? "Collapse" : "Expand"}
          </button>
        )}
      </div>
      <pre className={cn("max-h-[260px] overflow-auto whitespace-pre-wrap break-words px-2 pb-2 font-mono text-[12px] leading-[1.55]", tone === "danger" ? "text-danger" : "text-ink")}>{long && !expanded ? `${body.slice(0, 600)}…` : body}</pre>
    </div>
  );
}

/** Short human line for a finished step, derived from the tool's result shape. */
function summarize(step: AgentStep): string | null {
  if (step.type !== "tool_done" || !step.result || typeof step.result !== "object") return null;
  const r = step.result as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof r.message === "string") parts.push(r.message);
  else if (typeof r.name === "string") parts.push(r.name);
  if (typeof r.path === "string") parts.push(r.path);
  if (typeof r.filesCreated === "number" && r.filesCreated > 0) parts.push(`${r.filesCreated} files scaffolded`);
  if (typeof r.files === "number") parts.push(`${r.files} files`);
  if (typeof r.count === "number" && typeof r.skills !== "object") parts.push(`${r.count} results`);
  if (Array.isArray(r.skills)) parts.push(`${r.skills.length} skills`);
  if (typeof r.title === "string" && step.tool !== "get_skill") parts.push(r.title);
  if (typeof r.url === "string") parts.push(r.url);
  if (typeof r.previewUrl === "string") parts.push("preview shown");
  if (typeof r.filename === "string") parts.push(r.filename);
  if (typeof r.result === "string" && step.tool === "run_javascript") parts.push(r.result.slice(0, 80));
  if (typeof r.formatted === "string") parts.push(r.formatted);
  if (r.embeddable === false && typeof r.error === "string") parts.push(r.error);
  if (r.ok === false && typeof r.error === "string") parts.push(r.error);
  return parts.filter(Boolean).slice(0, 3).join(" · ") || null;
}
