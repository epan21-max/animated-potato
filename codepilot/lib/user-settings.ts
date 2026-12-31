/**
 * Server-side settings (SQLite `UserSetting`, one row per section). This is the
 * authoritative copy for the sections the server acts on (capabilities,
 * privacy, model defaults, agent); the browser mirrors its UI-only sections
 * here too so exports and backups are complete, but on load the browser's
 * localStorage wins for those.
 */
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ALL_SECTIONS, DEFAULT_SETTINGS, SERVER_SECTIONS, SettingsSchema, mergeSettings, type Settings, type SettingsSection } from "@/lib/settings/schema";

let cache: { at: number; value: Settings } | null = null;
const CACHE_TTL_MS = 1_500;

import { setLogLevel } from "@/lib/log-level";

function rowsToSettings(rows: { key: string; value: unknown }[]): Settings {
  const merged = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Record<string, unknown>;
  for (const row of rows) {
    if (!ALL_SECTIONS.includes(row.key as SettingsSection)) continue;
    const value = row.value && typeof row.value === "object" && !Array.isArray(row.value) ? (row.value as Record<string, unknown>) : null;
    if (!value) continue;
    merged[row.key] = { ...((merged[row.key] as Record<string, unknown>) ?? {}), ...value };
  }
  const parsed = SettingsSchema.safeParse(merged);
  if (parsed.success) return parsed.data;
  // A row with a stale/invalid value falls back to the defaults for that section.
  const fallback = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Record<string, unknown>;
  for (const section of ALL_SECTIONS) {
    const candidate = SettingsSchema.safeParse({ ...DEFAULT_SETTINGS, [section]: merged[section] });
    if (candidate.success) fallback[section] = candidate.data[section];
  }
  return fallback as unknown as Settings;
}

export async function getUserSettings(): Promise<Settings> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;
  const rows = await db.userSetting.findMany({ where: { key: { in: ALL_SECTIONS } } });
  const value = rowsToSettings(rows);
  setLogLevel(value.privacy.logLevel);
  cache = { at: Date.now(), value };
  return value;
}

export function invalidateSettingsCache() {
  cache = null;
}

/** Validate and persist a partial nested patch ({ section: { key: value } }). Returns the full document. */
export async function updateUserSettings(patch: unknown): Promise<Settings> {
  const current = await getUserSettings();
  const { settings, error } = mergeSettings(current, patch);
  if (error || !settings) throw new AppError("BAD_REQUEST", error ?? "Invalid settings.");
  const changed = Object.keys(patch as object).filter((k) => ALL_SECTIONS.includes(k as SettingsSection)) as SettingsSection[];
  for (const section of changed) {
    const value = settings[section] as unknown as Record<string, unknown>;
    await db.userSetting.upsert({ where: { key: section }, update: { value: JSON.parse(JSON.stringify(value)) }, create: { key: section, value: JSON.parse(JSON.stringify(value)) } });
  }
  invalidateSettingsCache();
  return getUserSettings();
}

/** Reset whole sections to their defaults (their rows are removed, so the defaults apply). */
export async function resetUserSettings(sections: SettingsSection[]): Promise<Settings> {
  await db.userSetting.deleteMany({ where: { key: { in: sections } } });
  invalidateSettingsCache();
  return getUserSettings();
}

export function serverSettingsDocument(settings: Settings): Partial<Settings> {
  const out: Partial<Settings> = {};
  for (const section of SERVER_SECTIONS) (out as Record<string, unknown>)[section] = settings[section];
  return out;
}
