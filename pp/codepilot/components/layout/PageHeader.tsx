import type { ReactNode } from "react";
import { SidebarExpandButton } from "@/components/layout/SidebarExpandButton";

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <header className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-4 md:px-8">
      <div className="min-w-0">
        <div className="-ml-2 flex items-center">
          <SidebarExpandButton />
          <h1 className="font-serif text-[26px] font-normal leading-tight tracking-[-0.02em] text-ink">{title}</h1>
        </div>
        {description && <p className="mt-1 max-w-[60ch] text-[14px] leading-relaxed text-ink-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
