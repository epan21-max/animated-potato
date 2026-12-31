"use client";

import type { RefObject } from "react";
import Link from "next/link";
import { AlertCircle, Check, Loader2, Search } from "lucide-react";
import { SidebarExpandButton } from "@/components/layout/SidebarExpandButton";
import { cn } from "@/lib/utils";
import { SETTINGS_PAGES, type SettingsPageId } from "@/components/settings/pages";

interface Props {
  page: SettingsPageId;
  query: string;
  onQuery: (value: string) => void;
  matches: number | null;
  status: "idle" | "saving" | "saved" | "error";
  message?: string;
  searchRef: RefObject<HTMLInputElement | null>;
}

/** Category list (240px), the settings search box and the auto-save indicator. */
export function SettingsSidebar({ page, query, onQuery, matches, status, message, searchRef }: Props) {
  const busy = status === "saving";
  return (
      <aside className="flex w-[240px] shrink-0 flex-col border-r border-line bg-canvas max-md:hidden" aria-label="Settings categories">
      <div className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-3">
        <SidebarExpandButton />
        <span className="font-serif text-[20px] tracking-[-0.02em] text-ink">Settings</span>
      </div>
      <div className="px-3 pb-2 pt-3">
        <label className="relative block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" strokeWidth={1.5} />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onQuery("");
            }}
            placeholder="Search settings"
            aria-label="Search settings"
            className="h-9 w-full rounded-button border border-transparent bg-transparent pl-8 pr-3 text-[14px] text-ink placeholder:text-ink-muted/70 transition-colors duration-150 focus:border-line focus:bg-surface focus:outline-none"
          />
        </label>
        {matches !== null && query && (
          <p className="mt-1.5 px-1 text-[12px] text-ink-muted" aria-live="polite">
            {matches} matching setting{matches === 1 ? "" : "s"}
          </p>
        )}
      </div>
      <nav className="flex flex-col gap-0.5 px-3" aria-label="Settings sections">
        {SETTINGS_PAGES.map(({ id, label, Icon }) => {
          const active = page === id;
          return (
            <Link
              key={id}
              href={`/settings/${id}`}
              aria-current={active ? "page" : undefined}
              className={cn("flex h-9 items-center gap-2.5 rounded-[8px] px-2.5 text-[14px] transition-colors duration-150", active ? "bg-surface-subtle text-ink" : "text-ink-muted hover:bg-surface-subtle/70 hover:text-ink")}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} /> {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto border-t border-line px-4 py-3" aria-live="polite">
        <p className={cn("flex items-center gap-1.5 text-[12.5px]", status === "error" ? "text-danger" : "text-ink-muted")}>
          {status === "error" ? <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.5} /> : busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} /> : status === "saved" ? <Check className="h-3.5 w-3.5 text-success" strokeWidth={1.5} /> : null}
          <span className="truncate">{status === "error" ? `Not saved: ${message ?? "error"}` : busy ? "Saving" : status === "saved" ? "Saved" : "Changes save automatically"}</span>
        </p>
      </div>
    </aside>
  );
}
