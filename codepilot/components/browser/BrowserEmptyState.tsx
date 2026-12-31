"use client";

import { Globe } from "lucide-react";

export function BrowserEmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center" data-testid="browser-empty">
      <Globe className="h-8 w-8 text-ink-muted" strokeWidth={1} />
      <p className="font-serif text-[20px] text-ink">No page open</p>
      <p className="max-w-[34ch] text-[13.5px] leading-relaxed text-ink-muted">Ask the agent in Agent mode to open a page, or type a URL in the address bar.</p>
    </div>
  );
}


