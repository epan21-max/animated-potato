"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
  group?: string;
}

interface Props {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  /** Show a search field inside the list (model picker). */
  searchable?: boolean;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}

/** Custom dropdown (button + popup list) with optional search and grouped options. */
export function Select({ value, options, onChange, ariaLabel, searchable, disabled, className, placeholder }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = options.find((o) => o.value === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q) || o.group?.toLowerCase().includes(q)) : options;
  }, [options, query]);
  const groups = useMemo(() => {
    const map = new Map<string, SelectOption[]>();
    for (const o of filtered) {
      const key = o.group ?? "";
      map.set(key, [...(map.get(key) ?? []), o]);
    }
    return [...map.entries()];
  }, [filtered]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((i) => Math.min(filtered.length - 1, i + 1));
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
      }
      if (e.key === "Enter") {
        const pick = filtered[active];
        if (pick) {
          e.preventDefault();
          onChange(pick.value);
          setOpen(false);
        }
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, filtered, active, onChange]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActive(Math.max(0, options.findIndex((o) => o.value === value)));
      requestAnimationFrame(() => searchable && inputRef.current?.focus());
    }
  }, [open, searchable, options, value]);

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-full min-w-[180px] items-center justify-between gap-2 rounded-button border border-line bg-surface px-3 text-left text-[14px] text-ink transition-colors duration-150 hover:border-ink/20 focus:border-ink/40 focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
      >
        <span className="truncate">{selected?.label ?? placeholder ?? "Select"}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-150", open && "rotate-180")} strokeWidth={1.5} />
      </button>
      {open && (
        <div role="listbox" aria-label={ariaLabel} className="fade-up absolute left-0 right-0 z-40 mt-1 max-h-[320px] overflow-y-auto rounded-card border border-line bg-surface p-1 shadow-modal">
          {searchable && (
            <label className="flex items-center gap-2 border-b border-line px-2 pb-1.5 pt-1">
              <Search className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />
              <input ref={inputRef} value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} placeholder="Search" aria-label="Search options" className="h-7 w-full bg-transparent text-[13.5px] text-ink placeholder:text-ink-muted/70 focus:outline-none" />
            </label>
          )}
          {filtered.length === 0 && <p className="px-2 py-2 text-[13px] text-ink-muted">No matches.</p>}
          {groups.map(([group, items]) => (
            <div key={group || "__none"} role="group" aria-label={group || undefined}>
              {group && <p className="px-2 pb-0.5 pt-1.5 text-[11.5px] font-medium text-ink-muted">{group}</p>}
              {items.map((o) => {
                const isActive = filtered[active]?.value === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="option"
                    aria-selected={o.value === value}
                    onMouseEnter={() => setActive(filtered.findIndex((f) => f.value === o.value))}
                    onClick={() => {
                      onChange(o.value);
                      setOpen(false);
                    }}
                    className={cn("flex w-full items-start justify-between gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13.5px] text-ink transition-colors duration-100", isActive && "bg-surface-subtle")}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-mono text-[12.5px]">{o.label}</span>
                      {o.hint && <span className="block truncate text-[12px] text-ink-muted">{o.hint}</span>}
                    </span>
                    {o.value === value && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={1.5} />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
