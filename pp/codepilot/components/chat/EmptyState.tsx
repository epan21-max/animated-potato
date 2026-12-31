"use client";

import { ArrowUpRight } from "lucide-react";
import { useChatStore } from "@/lib/client/chat-store";

const SUGGESTIONS = [
  { command: "/code-review", title: "Review code", hint: "Paste a function and get findings grouped by severity." },
  { command: "/explain", title: "Explain code", hint: "Walk through unfamiliar code from the big picture down to each line." },
  { command: "/test", title: "Write tests", hint: "Generate unit tests that cover edge cases and failure modes." },
  { command: "/debug", title: "Debug an error", hint: "Share a stack trace and narrow down the root cause." },
];

export function EmptyState() {
  const requestInsert = useChatStore((s) => s.requestInsert);
  const conversationsLoaded = useChatStore((s) => s.loaded);
  const hasConversations = useChatStore((s) => s.conversations.length > 0);
  const noSkills = useChatStore((s) => s.skillsLoaded && s.skills.filter((x) => x.enabled).length === 0);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="m-auto flex min-h-full w-full max-w-[640px] flex-col justify-center px-6 py-10">
        <h1 className="font-serif text-[34px] font-normal leading-[1.15] tracking-[-0.02em] text-ink md:text-[40px]">What are we working on?</h1>
        <p className="mt-3 max-w-[46ch] text-[15px] leading-relaxed text-ink-muted">
          {conversationsLoaded && !hasConversations
            ? "Start a new chat to begin. Skills and artifacts are available once you send a message."
            : noSkills
              ? "No skills enabled. Type / to pick one, or open Skills to manage."
              : "Paste code, describe a bug, drop a file, or start with a skill. Type / in the input to see what is available."}
        </p>
        <div className="mt-8 grid gap-3 sm:grid-cols-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s.command}
              type="button"
              onClick={() => requestInsert(`${s.command} `)}
              className="group flex items-start justify-between gap-3 rounded-card border border-line bg-surface p-4 text-left transition-colors duration-150 hover:border-ink/25 hover:bg-surface-subtle"
            >
              <span>
                <span className="block text-[15px] font-medium text-ink">{s.title}</span>
                <span className="mt-1 block text-[13.5px] leading-relaxed text-ink-muted">{s.hint}</span>
                <span className="mt-2 block font-mono text-[12px] text-accent">{s.command}</span>
              </span>
              <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted transition-colors duration-150 group-hover:text-ink" strokeWidth={1.5} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
