import { db } from "@/lib/db";
import { DEFAULT_MODEL, isAvailableModel } from "@/lib/ai/models";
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
  defaultModel: DEFAULT_MODEL,
  autoInvoke: true,
  classifierThreshold: 0.7,
  maxSkillsPerMessage: 3,
  autoDetectArtifacts: true,
  artifactMinLines: 15,
  previewTheme: "light",
  contextWarnPercent: 80,
  autoSummarize: false,
};

const KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[];

function clampNumber(n: unknown, min: number, max: number, fallback: number) {
  return typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Validate a patch field by field; returns the normalised values or an error message. */
export function normalizeSettingsPatch(patch: SettingsPatch): { value?: Partial<AppSettings>; error?: string } {
  const value: Partial<AppSettings> = {};
  if (patch.defaultModel !== undefined) {
    if (!isAvailableModel(patch.defaultModel)) return { error: "Unknown model." };
    value.defaultModel = patch.defaultModel;
  }
  if (patch.autoInvoke !== undefined) {
    if (typeof patch.autoInvoke !== "boolean") return { error: "autoInvoke must be a boolean." };
    value.autoInvoke = patch.autoInvoke;
  }
  if (patch.classifierThreshold !== undefined) {
    const n = clampNumber(patch.classifierThreshold, 0.5, 0.9, NaN);
    if (Number.isNaN(n)) return { error: "classifierThreshold must be a number between 0.5 and 0.9." };
    value.classifierThreshold = Math.round(n * 100) / 100;
  }
  if (patch.maxSkillsPerMessage !== undefined) {
    const n = clampNumber(patch.maxSkillsPerMessage, 1, 8, NaN);
    if (Number.isNaN(n)) return { error: "maxSkillsPerMessage must be a number between 1 and 8." };
    value.maxSkillsPerMessage = Math.round(n);
  }
  if (patch.autoDetectArtifacts !== undefined) {
    if (typeof patch.autoDetectArtifacts !== "boolean") return { error: "autoDetectArtifacts must be a boolean." };
    value.autoDetectArtifacts = patch.autoDetectArtifacts;
  }
  if (patch.artifactMinLines !== undefined) {
    const n = clampNumber(patch.artifactMinLines, 5, 200, NaN);
    if (Number.isNaN(n)) return { error: "artifactMinLines must be a number between 5 and 200." };
    value.artifactMinLines = Math.round(n);
  }
  if (patch.previewTheme !== undefined) {
    if (patch.previewTheme !== "light" && patch.previewTheme !== "dark") return { error: "previewTheme must be light or dark." };
    value.previewTheme = patch.previewTheme;
  }
  if (patch.contextWarnPercent !== undefined) {
    const n = clampNumber(patch.contextWarnPercent, 50, 100, NaN);
    if (Number.isNaN(n)) return { error: "contextWarnPercent must be a number between 50 and 100." };
    value.contextWarnPercent = Math.round(n);
  }
  if (patch.autoSummarize !== undefined) {
    if (typeof patch.autoSummarize !== "boolean") return { error: "autoSummarize must be a boolean." };
    value.autoSummarize = patch.autoSummarize;
  }
  return { value };
}

export async function getSettings(): Promise<AppSettings> {
  const rows = await db.setting.findMany({ where: { key: { in: KEYS } } });
  const map: Record<string, unknown> = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const merged: AppSettings = { ...DEFAULT_SETTINGS };
  if (typeof map.defaultModel === "string" && isAvailableModel(map.defaultModel)) merged.defaultModel = map.defaultModel;
  if (typeof map.autoInvoke === "boolean") merged.autoInvoke = map.autoInvoke;
  merged.classifierThreshold = clampNumber(map.classifierThreshold, 0.5, 0.9, DEFAULT_SETTINGS.classifierThreshold);
  merged.maxSkillsPerMessage = Math.round(clampNumber(map.maxSkillsPerMessage, 1, 8, DEFAULT_SETTINGS.maxSkillsPerMessage));
  if (typeof map.autoDetectArtifacts === "boolean") merged.autoDetectArtifacts = map.autoDetectArtifacts;
  merged.artifactMinLines = Math.round(clampNumber(map.artifactMinLines, 5, 200, DEFAULT_SETTINGS.artifactMinLines));
  if (map.previewTheme === "light" || map.previewTheme === "dark") merged.previewTheme = map.previewTheme;
  merged.contextWarnPercent = Math.round(clampNumber(map.contextWarnPercent, 50, 100, DEFAULT_SETTINGS.contextWarnPercent));
  if (typeof map.autoSummarize === "boolean") merged.autoSummarize = map.autoSummarize;
  return merged;
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  for (const key of KEYS) {
    if (patch[key] === undefined) continue;
    const value = patch[key] as unknown;
    await db.setting.upsert({ where: { key }, update: { value: toJson(value) }, create: { key, value: toJson(value) } });
  }
  return getSettings();
}
