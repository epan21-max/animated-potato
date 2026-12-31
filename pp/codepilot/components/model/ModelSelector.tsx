"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CATEGORY_LABELS, CATEGORY_ORDER, getModelMeta, searchModels, type ModelMeta } from "@/lib/ai/models";
import { cn } from "@/lib/utils";

interface Props {
  value: string;
  onChange: (model: string) => void;
  className?: string;
  compact?: boolean;
}

/** Dropdown with search, category groups and badges; renders every one of the 42 catalogue models. */
export function ModelSelector({ value, onChange, className, compact }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const current = getModelMeta(value) ?? { ...getModelMeta("ryna/qwen3.8-flash")!, id: value };

  const results = useMemo(() => searchModels(query), [query]);
  const groups = CATEGORY_ORDER.map((category) => ({ category, models: results.filter((m) => m.category === category) })).filter((g) => g.models.length > 0);

  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQuery(""); }}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Model: ${current.label}. Change model`}
          className={cn(
            "inline-flex h-8 max-w-[220px] items-center gap-1.5 rounded-button border border-transparent px-2 text-[13px] text-ink-muted transition-colors duration-150 hover:border-line hover:bg-surface hover:text-ink data-[state=open]:border-line data-[state=open]:bg-surface",
            className,
          )}
        >
          <span className="truncate">{compact ? current.label.replace(/^(deepseek|qwen|mistral|glm)-/, "") : current.label}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(360px,calc(100vw-2rem))] p-0" aria-label="Choose a model">
        <div className="border-b border-line p-2">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" strokeWidth={1.5} />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search 42 models"
              aria-label="Search models"
              className="h-9 w-full rounded-[8px] bg-surface-subtle pl-8 pr-3 text-[14px] text-ink placeholder:text-ink-muted/70 focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </label>
        </div>
        <div className="max-h-[340px] overflow-y-auto p-1">
          {groups.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-ink-muted">No model matches that search.</p>}
          {groups.map((g) => (
            <div key={g.category} className="mb-1">
              <p className="px-2 pb-1 pt-2 text-[11.5px] font-medium text-ink-muted">{CATEGORY_LABELS[g.category]}</p>
              {g.models.map((m) => (
                <ModelRow key={m.id} model={m} selected={m.id === value} onPick={() => { onChange(m.id); setOpen(false); }} />
              ))}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ModelRow({ model, selected, onPick }: { model: ModelMeta; selected: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onPick}
      className={cn("flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left text-[13.5px] text-ink transition-colors duration-150 hover:bg-surface-subtle", selected && "bg-surface-subtle")}
    >
      <span className={cn("w-4 shrink-0", !selected && "invisible")}>
        <Check className="h-4 w-4 text-accent" strokeWidth={1.5} />
      </span>
      <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{model.label}</span>
      {model.badges.map((b) => (
        <Badge key={b} variant={b === "Free" ? "accent" : "default"} className="shrink-0">
          {b}
        </Badge>
      ))}
    </button>
  );
}
