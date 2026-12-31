import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Every file CodePilot writes lives under `data/` (gitignored): uploaded chat files,
 * extracted skills and ZIP exports. Override with CODEPILOT_DATA_DIR (tests, CI).
 * Nothing user-generated is ever placed in /public; files are served through API routes.
 */
let cached: string | null = null;

export function getDataDir(): string {
  if (cached) return cached;
  const base = process.env.CODEPILOT_DATA_DIR || resolve(process.cwd(), "data");
  cached = base;
  return base;
}

export function dataPath(...segments: string[]): string {
  return resolve(getDataDir(), ...segments);
}

/** Ensure a sub-directory of data/ exists and return its absolute path. */
export function ensureDataDir(...segments: string[]): string {
  const dir = dataPath(...segments);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export const SKILLS_DIR = () => ensureDataDir("skills");
export const SKILL_ZIPS_DIR = () => ensureDataDir("skills", ".zips");
export const SKILL_TMP_DIR = () => ensureDataDir("skills", ".tmp");
export const UPLOADS_DIR = () => ensureDataDir("uploads");
export const PENDING_UPLOADS_DIR = () => ensureDataDir("uploads", "pending");

/** Relative path from data/ (portable across machines; stored in the database). */
export function toDataRelative(absolute: string): string {
  const root = getDataDir();
  const norm = absolute.split("\\").join("/");
  const rootNorm = root.split("\\").join("/");
  return norm.startsWith(rootNorm + "/") ? norm.slice(rootNorm.length + 1) : norm;
}

export function fromDataRelative(relative: string): string {
  return resolve(getDataDir(), relative);
}
