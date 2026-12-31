"use client";

import Link from "next/link";
import { Plus, Settings2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SkillIcon } from "@/components/skills/SkillIcon";
import type { SkillRecord } from "@/lib/ai/protocol";

export function SkillPicker({ skills, onPick, disabled }: { skills: SkillRecord[]; onPick: (name: string) => void; disabled?: boolean }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Add a skill"
          disabled={disabled}
          className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-ink-muted transition-colors duration-150 hover:bg-surface-subtle hover:text-ink disabled:opacity-50"
        >
          <Plus className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-[300px] p-0">
        <p className="px-3 pb-1 pt-2.5 text-[12px] font-medium text-ink-muted">Insert a skill</p>
        {skills.length === 0 ? (
          <p className="px-3 pb-3 text-[13px] text-ink-muted">
            No enabled skills yet. <Link href="/skills" className="text-accent underline underline-offset-4">Install one</Link>.
          </p>
        ) : (
          <ul className="max-h-[280px] overflow-y-auto p-1">
            {skills.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onPick(s.name)}
                  className="flex w-full items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-left transition-colors duration-150 hover:bg-surface-subtle"
                >
                  <SkillIcon icon={s.icon} className="h-4 w-4 shrink-0 text-ink-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] text-ink">{s.displayName}</span>
                    <span className="block truncate text-[12px] text-ink-muted">{s.description}</span>
                  </span>
                  <span className="font-mono text-[12px] text-accent">/{s.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-line p-1">
          <Link href="/skills" className="flex items-center gap-2 rounded-[6px] px-2 py-1.5 text-[13px] text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink">
            <Settings2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Manage skills
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
