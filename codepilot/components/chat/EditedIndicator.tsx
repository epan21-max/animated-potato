"use client";

import { Pencil } from "lucide-react";

/** Small "edited" marker next to a user message that was changed after sending. */
export function EditedIndicator() {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted" title="Edited. Replies after the edit were regenerated.">
      <Pencil className="h-3 w-3" strokeWidth={1.5} /> edited
    </span>
  );
}
