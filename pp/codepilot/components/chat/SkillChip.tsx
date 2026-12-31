"use client";

import { X } from "lucide-react";
import { SkillIcon } from "@/components/skills/SkillIcon";
import { cn } from "@/lib/utils";

export function SkillChip({ name, displayName, icon, onRemove, className, size = "md" }: { name: string; displayName?: string; icon?: string; onRemove?: () => void; className?: string; size?: "md" | "sm" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-[6px] border border-accent/30 bg-accent-soft font-mono text-ink",
        size === "sm" ? "px-1.5 py-px text-[11.5px]" : "py-1 pl-2 pr-1.5 text-[12.5px]",
        className,
      )}
    >
      <SkillIcon icon={icon} className="h-3.5 w-3.5 text-accent" />
      <span>/{name}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove /${name}`}
          onClick={onRemove}
          className="-mr-0.5 rounded-[4px] p-0.5 text-ink-muted transition-colors hover:bg-accent/15 hover:text-ink"
        >
          <X className="h-3 w-3" strokeWidth={1.5} />
        </button>
      )}
    </span>
  );
}
