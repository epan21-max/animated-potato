"use client";

import { useState } from "react";
import { X } from "lucide-react";

/** Tag input for trigger phrases: Enter or a comma adds one, Backspace on an empty field removes the last. */
export function TriggerInput({ value, onChange, id }: { value: string[]; onChange: (next: string[]) => void; id?: string }) {
  const [draft, setDraft] = useState("");

  const add = (raw: string) => {
    const parts = raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (parts.length === 0) return;
    onChange([...value, ...parts.filter((p) => !value.includes(p))]);
    setDraft("");
  };

  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-button border border-line bg-surface px-2 py-1.5 transition-colors focus-within:border-ink/40 focus-within:ring-2 focus-within:ring-accent/20">
      {value.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-[6px] bg-surface-subtle px-2 py-0.5 font-mono text-[12.5px] text-ink">
          {t}
          <button type="button" aria-label={`Remove trigger ${t}`} onClick={() => onChange(value.filter((v) => v !== t))} className="text-ink-muted hover:text-ink">
            <X className="h-3 w-3" strokeWidth={1.5} />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Tab") {
            if (draft.trim()) {
              e.preventDefault();
              add(draft);
            }
          } else if (e.key === "Backspace" && !draft && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={() => draft.trim() && add(draft)}
        placeholder={value.length === 0 ? "Type a phrase and press Enter" : "Add another"}
        className="min-w-[160px] flex-1 bg-transparent text-[14px] text-ink placeholder:text-ink-muted/70 focus:outline-none"
      />
    </div>
  );
}
