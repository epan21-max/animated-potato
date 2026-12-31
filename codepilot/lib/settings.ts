/**
 * Flat view of the settings for the existing routes (/api/chat, /api/classify,
 * context). Since Phase 2 the nested document in `UserSetting` is the source of
 * truth (`lib/user-settings.ts`); this module maps it to the flat keys those
 * routes already use and migrates rows from the previous `Setting` table once.
 */
import { db } from "@/lib/db";
import { isAvailableModel } from "@/lib/ai/models";
import { getUserSettings, invalidateSettingsCache, updateUserSettings } from "@/lib/user-settings";
import { DEFAULT_SETTINGS as NESTED_DEFAULTS } from "@/lib/settings/schema";
import { toJson } from "@/lib/utils";

export interface AppSettings {
  defaultModel: string;
  autoInvoke: boolean;
  /** Classifier confidence threshold for auto-invoke (0.5–0.9). */
  classifierThreshold: number;
  /** Maximum number of skills auto-invoked for one message. */
  maxSkillsPerMessage: number;
  /** Detect complete files in replies and save them as artifacts. */
  autoDetectArtifacts: boolean;
  /** Minimum lines for a code block to be extracted automatically. */
  artifactMinLines: number;
  previewTheme: "light" | "dark";
  /** Context usage percentage at which the Context tab warns (default 80). */
  contextWarnPercent: number;
  /** Summarize automatically once the context passes the warning threshold. */
  autoSummarize: boolean;
}

export type SettingsPatch = Partial<Record<keyof AppSettings, unknown>>;

export const DEFAULT_SETTINGS: AppSettings = {
  defaultModel: NESTED_DEFAULTS.modelDefaults.chatModel,
  autoInvoke: NESTED_DEFAULTS.capabilities.skillAutoInvoke,
  classifierThreshold: NESTED_DEFAULTS.capabilities.skillAutoInvokeThreshold,
  maxSkillsPerMessage: NESTED_DEFAULTS.capabilities.maxSkillsPerMessage,
  autoDetectArtifacts: NESTED_DEFAULTS.capabilities.autoDetectArtifacts,
  artifactMinLines: NESTED_DEFAULTS.capabilities.artifactMinLines,
  previewTheme: NESTED_DEFAULTS.appearance.previewTheme,
  contextWarnPercent: NESTED_DEFAULTS.modelDefaults.contextWarnPercent,
  autoSummarize: NESTED_DEFAULTS.modelDefaults.autoSummarize,
};

let migrated = false;

/** Copy the pre-Phase-2 flat rows into the nested store the first time they are read. */
async function migrateFlatRows() {
  if (migrated) return;
  migrated = true;
  const nested = await db.userSetting.count();
  if (nested > 0) return;
  const rows = await db.setting.findMany();
  if (rows.length === 0) return;
  const map: Record<string, unknown> = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const patch: Record<string, Record<string, unknown>> = {};
  if (typeof map.defaultModel === "string" && isAvailableModel(map.defaultModel)) patch.modelDefaults = { chatModel: map.defaultModel };
  if (typeof map.autoInvoke === "boolean") patch.capabilities = { skillAutoInvoke: map.autoInvoke };
  if (Object.keys(patch).length) await updateUserSettings(patch).catch(() => {});
}

export async function getSettings(): Promise<AppSettings> {
  await migrateFlatRows();
  const s = await getUserSettings();
  return {
    defaultModel: s.modelDefaults.chatModel,
    autoInvoke: s.capabilities.skillAutoInvoke,
    classifierThreshold: s.capabilities.skillAutoInvokeThreshold,
    maxSkillsPerMessage: s.capabilities.maxSkillsPerMessage,
    autoDetectArtifacts: s.capabilities.autoDetectArtifacts,
    artifactMinLines: s.capabilities.artifactMinLines,
    previewTheme: s.appearance.previewTheme,
    contextWarnPercent: s.modelDefaults.contextWarnPercent,
    autoSummarize: s.modelDefaults.autoSummarize,
  };
}

/** Flat update from the legacy PUT /api/settings: routed into the nested store. */
export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const nested: Record<string, Record<string, unknown>> = {};
  if (patch.defaultModel !== undefined) nested.modelDefaults = { chatModel: patch.defaultModel };
  if (patch.autoInvoke !== undefined) nested.capabilities = { skillAutoInvoke: patch.autoInvoke };
  if (patch.classifierThreshold !== undefined) nested.capabilities = { ...nested.capabilities, skillAutoInvokeThreshold: patch.classifierThreshold };
  if (patch.maxSkillsPerMessage !== undefined) nested.capabilities = { ...nested.capabilities, maxSkillsPerMessage: patch.maxSkillsPerMessage };
  if (patch.autoDetectArtifacts !== undefined) nested.capabilities = { ...nested.capabilities, autoDetectArtifacts: patch.autoDetectArtifacts };
  if (patch.artifactMinLines !== undefined) nested.capabilities = { ...nested.capabilities, artifactMinLines: patch.artifactMinLines };
  if (patch.previewTheme !== undefined) nested.appearance = { previewTheme: patch.previewTheme };
  if (patch.contextWarnPercent !== undefined) nested.modelDefaults = { ...nested.modelDefaults, contextWarnPercent: patch.contextWarnPercent };
  if (patch.autoSummarize !== undefined) nested.modelDefaults = { ...nested.modelDefaults, autoSummarize: patch.autoSummarize };
  if (Object.keys(nested).length) await updateUserSettings(nested);
  invalidateSettingsCache();
  return getSettings();
}

/** Still used by the seed script and tests to write a flat key directly. */
export async function writeFlatSetting(key: string, value: unknown) {
  await db.setting.upsert({ where: { key }, update: { value: toJson(value) }, create: { key, value: toJson(value) } });
}
