"use client";

import { useMemo } from "react";
import type { ToolPermission } from "@/lib/agent/types";
import { cn } from "@/lib/utils";

export interface ToolMeta {
  name: string;
  category: string;
  description: string;
  readOnly: boolean;
  dangerous: boolean;
  default: ToolPermission;
  permission: ToolPermission;
  requires: string | null;
  /** False when the capability this tool depends on is off. */
  enabled?: boolean;
}

const CATEGORY_LABEL: Record<string, string> = { skill: "Skills", browser: "Browser", build: "Website", file: "Files", system: "System" };
const CAPABILITY_LABEL: Record<string, string> = { browserTool: "browser tool", fileWorkspace: "file workspace", webFetch: "web fetch", codeExecution: "code execution" };

/** Tool name | Allow | Ask | Block — one radio group per row. */
export function ToolPermissionTable({ tools, onChange }: { tools: ToolMeta[]; onChange: (tool: string, permission: ToolPermission) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, ToolMeta[]>();
    for (const t of tools) map.set(t.category, [...(map.get(t.category) ?? []), t]);
    return [...map.entries()];
  }, [tools]);

  return (
    <div className="overflow-x-auto py-2" role="table" aria-label="Tool permissions">
      <div role="row" className="grid min-w-[520px] grid-cols-[1fr_72px_72px_72px] items-center gap-2 border-b border-line px-2 pb-2 text-[12px] font-medium text-ink-muted">
        <span role="columnheader">Tool</span>
        {(["allow", "ask", "block"] as const).map((p) => (
          <span key={p} role="columnheader" className="text-center capitalize">
            {p}
          </span>
        ))}
      </div>
      {groups.map(([category, items]) => (
        <div key={category} role="rowgroup" aria-label={CATEGORY_LABEL[category] ?? category}>
          <p className="px-2 pb-1 pt-3 text-[11.5px] font-medium uppercase tracking-wide text-ink-muted">{CATEGORY_LABEL[category] ?? category}</p>
          {items.map((t) => {
            const gated = Boolean(t.requires) && t.enabled === false;
            return (
              <div key={t.name} role="row" className="grid min-w-[520px] grid-cols-[1fr_72px_72px_72px] items-center gap-2 rounded-[6px] px-2 py-1.5 hover:bg-surface-subtle/60" data-search={`${t.name} ${t.description} ${t.category}`.toLowerCase()}>
                <div role="cell" className="min-w-0">
                  <p className="flex items-center gap-1.5 font-mono text-[12.5px] text-ink">
                    {t.name}
                    {t.dangerous && <span className="rounded-[4px] border border-danger/30 bg-danger/10 px-1 text-[10.5px] font-sans font-medium text-danger">destructive</span>}
                    {t.readOnly && <span className="rounded-[4px] border border-line px-1 text-[10.5px] font-sans text-ink-muted">read-only</span>}
                  </p>
                  <p className="truncate text-[12px] text-ink-muted" title={t.description}>
                    {t.description}
                    {gated && <span className="text-warning"> · disabled in Capabilities ({CAPABILITY_LABEL[t.requires!]}); enable it there to use this tool.</span>}
                  </p>
                </div>
                <div role="cell" className="col-span-3 flex items-center gap-2">
                  <div role="radiogroup" aria-label={`Permission for ${t.name}`} className="grid w-full grid-cols-3 gap-1">
                    {(["allow", "ask", "block"] as const).map((p) => {
                      const active = t.permission === p;
                      return (
                        <button
                          key={p}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={gated && p !== "block"}
                          onClick={() => onChange(t.name, p)}
                          className={cn(
                            "h-7 rounded-[6px] border text-[12px] capitalize transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50",
                            active ? (p === "allow" ? "border-success/40 bg-success/10 text-success" : p === "ask" ? "border-warning/40 bg-warning/10 text-warning" : "border-danger/40 bg-danger/10 text-danger") : "border-line text-ink-muted hover:border-ink/30 hover:text-ink",
                          )}
                        >
                          {p}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

