"use client";

/**
 * Local-only telemetry (Settings → Privacy). CodePilot has no analytics backend
 * and never sends anything: when "analytics" is on, feature-usage events are
 * appended to a small log in this browser; "crash reports" does the same for
 * uncaught errors. Both logs are shown and cleared on the Data & Storage page.
 */
import { useSettingsStore } from "@/lib/settings/store";

const USAGE_KEY = "codepilot-usage";
const CRASH_KEY = "codepilot-crashes";
const MAX_ENTRIES = 200;

export interface UsageEntry {
  event: string;
  at: string;
  detail?: string;
}

function read<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as T[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(key: string, entries: unknown[]) {
  try {
    localStorage.setItem(key, JSON.stringify(entries.slice(-MAX_ENTRIES)));
  } catch {
    /* quota or privacy mode */
  }
}

export function track(event: string, detail?: string) {
  if (!useSettingsStore.getState().settings.privacy.analytics) return;
  write(USAGE_KEY, [...read<UsageEntry>(USAGE_KEY), { event, at: new Date().toISOString(), detail }]);
}

export function recordCrash(message: string, source?: string) {
  if (!useSettingsStore.getState().settings.privacy.crashReports) return;
  write(CRASH_KEY, [...read<UsageEntry>(CRASH_KEY), { event: "crash", at: new Date().toISOString(), detail: `${source ? `${source}: ` : ""}${message}` }]);
}

export function readUsage(): UsageEntry[] {
  return read<UsageEntry>(USAGE_KEY);
}

export function readCrashes(): UsageEntry[] {
  return read<UsageEntry>(CRASH_KEY);
}

export function clearLocalLogs() {
  localStorage.removeItem(USAGE_KEY);
  localStorage.removeItem(CRASH_KEY);
}

/** Install the window-level handlers once (AppShell). */
export function installCrashCapture() {
  if (typeof window === "undefined") return () => {};
  const onError = (e: ErrorEvent) => recordCrash(e.message, e.filename ? `${e.filename}:${e.lineno}` : undefined);
  const onRejection = (e: PromiseRejectionEvent) => recordCrash(e.reason instanceof Error ? e.reason.message : String(e.reason), "unhandledrejection");
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
