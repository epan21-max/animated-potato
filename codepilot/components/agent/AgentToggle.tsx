"use client";

import { Bot } from "lucide-react";
import { useSettingsStore } from "@/lib/settings/store";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** ChatInput switch for agent mode: when on, the next message runs through the tool-use loop. */
export function AgentToggle({ disabled }: { disabled?: boolean }) {
  const active = useSettingsStore((s) => s.agentMode);
  const toggle = useSettingsStore((s) => s.toggleAgentMode);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          role="switch"
          aria-checked={active}
          aria-label="Agent mode"
          title="Agent mode"
          disabled={disabled}
          onClick={() => toggle()}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-[6px] border px-2 text-[12.5px] font-medium transition-colors duration-150 disabled:opacity-50",
            active ? "border-accent/40 bg-accent-soft text-accent" : "border-transparent text-ink-muted hover:bg-surface-subtle hover:text-ink",
          )}
          data-testid="agent-toggle"
        >
          <Bot className="h-3.5 w-3.5" strokeWidth={1.5} />
          Agent
          <span className={cn("relative inline-flex h-3.5 w-6 items-center rounded-full transition-colors duration-150", active ? "bg-accent" : "bg-line")} aria-hidden="true">
            <span className={cn("absolute h-2.5 w-2.5 rounded-full bg-white shadow-soft transition-transform duration-150", active ? "translate-x-[13px]" : "translate-x-[2px]")} />
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{active ? "Agent mode on: the assistant can use tools (skills, browser, files)." : "Allow the assistant to use tools (skills, browser, files)"}</TooltipContent>
    </Tooltip>
  );
}
