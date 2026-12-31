import { clsx, type ClassValue } from "clsx";
import type { Prisma } from "@prisma/client";
import { twMerge } from "tailwind-merge";

/** Plain JSON for Prisma Json columns (arrays/objects from typed records). */
export function toJson<T>(value: T): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
}

/** Read a Prisma Json column as an array of the given shape (bad data becomes []). */
export function jsonArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as unknown as T[]) : [];
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** "Code Reviewer" -> "code-reviewer" */
export function slugify(input: string) {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export const SKILL_NAME_REGEX = /^[a-z0-9][a-z0-9-]{1,47}$/;

export function truncate(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

export function maskKey(key: string | undefined) {
  if (!key) return "Not configured";
  if (key.length <= 8) return "•".repeat(key.length);
  return `${"•".repeat(8)}${key.slice(-4)}`;
}

export function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function formatSeconds(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m}m ${r}s` : `${m}m`;
}

export function countWords(text: string) {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

/** Bucket label for the sidebar: Today / Yesterday / Last 7 days / Older. */
export function dayBucket(iso: string | Date, now = new Date()): "today" | "yesterday" | "week" | "older" {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const day = startOfDay(d);
  const today = startOfDay(now);
  const diffDays = Math.round((today - day) / 86_400_000);
  if (diffDays <= 0) return "today";
  if (diffDays === 1) return "yesterday";
  if (diffDays < 7) return "week";
  return "older";
}

export const DAY_BUCKET_LABELS: Record<ReturnType<typeof dayBucket>, string> = {
  today: "Today",
  yesterday: "Yesterday",
  week: "Last 7 days",
  older: "Older",
};

export function formatDayTime(iso: string | Date) {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/**
 * Small fuzzy matcher (subsequence with word-start bonus). Returns a score (higher is
 * better) or null when the query is not a subsequence of the text. Used for chat search.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const t = text.toLowerCase();
  let score = 0;
  let ti = 0;
  let lastMatch = -2;
  for (const ch of q) {
    const idx = t.indexOf(ch, ti);
    if (idx === -1) return null;
    if (idx === lastMatch + 1) score += 3; // consecutive
    if (idx === 0 || /[\s/._-]/.test(t[idx - 1])) score += 4; // word start
    score += 1;
    lastMatch = idx;
    ti = idx + 1;
  }
  return score - Math.max(0, t.length - 80) / 100;
}

export function formatBytesClient(bytes: number): string {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
