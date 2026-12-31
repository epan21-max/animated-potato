"use client";

import Link from "next/link";
import { SkillIcon } from "@/components/skills/SkillIcon";
import type { SkillRecord } from "@/lib/ai/protocol";
import { cn } from "@/lib/utils";

interface Props {
  skills: SkillRecord[];
  index: number;
  onHover: (i: number) => void;
  onPick: (skill: SkillRecord) => void;
}

/** Autocomplete for `/` commands. Rendered above the input; keyboard handling lives in ChatInput. */
export function SlashCommandMenu({ skills, index, onHover, onPick }: Props) {
  return (
    <div role="listbox" aria-label="Skills" className="fade-up absolute bottom-full left-3 z-20 mb-2 w-[min(440px,calc(100%-1.5rem))] overflow-hidden rounded-card border border-line bg-surface shadow-modal">
      {skills.length === 0 ? (
        <div className="px-4 py-3 text-[13.5px] text-ink-muted">
          No skill matches. <Link href="/skills" className="text-accent underline underline-offset-4 hover:text-accent-hover">Browse installed skills</Link>
        </div>
      ) : (
        <ul className="max-h-[320px] overflow-y-auto p-1">
          {skills.map((s, i) => (
            <li key={s.id}>
              <button
                type="button"
                role="option"
                aria-selected={i === index}
                onMouseEnter={() => onHover(i)}
                onClick={() => onPick(s)}
                className={cn("flex w-full items-start gap-3 rounded-[8px] px-2.5 py-2 text-left transition-colors duration-150", i === index ? "bg-surface-subtle" : "hover:bg-surface-subtle")}
              >
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-line bg-surface text-ink-muted">
                  <SkillIcon icon={s.icon} className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="text-[14px] font-medium text-ink">{s.displayName}</span>
                    <span className="font-mono text-[12px] text-accent">/{s.name}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[12.5px] text-ink-muted">{s.description}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-3 border-t border-line px-3 py-1.5 text-[11.5px] text-ink-muted">
        <span className="flex items-center gap-1"><kbd className="rounded-[4px] border border-line px-1">Tab</kbd> to insert</span>
        <span className="flex items-center gap-1"><kbd className="rounded-[4px] border border-line px-1">Esc</kbd> to dismiss</span>
      </div>
    </div>
  );
}
