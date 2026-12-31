/**
 * Skill package inspection + installation.
 *
 * Shared by the manual upload route (Skills → Upload ZIP, which shows a review
 * step so the user can edit the command, display name and description before
 * anything is written) and by the agent tools `inspect_skill_package` /
 * `install_skill` (a ZIP attached to a chat message).
 *
 * Nothing inside a package is executed: the files are unpacked under
 * data/skills/<name>/ and listed in the skill manifest.
 */
import { db } from "@/lib/db";
import type { Skill } from "@prisma/client";
import { AppError } from "@/lib/errors";
import type { SkillFileEntry } from "@/lib/ai/protocol";
import { toJson } from "@/lib/utils";
import { applySkillMdFields, deriveDisplayName, parseSkillMd, validateSkillMd, type SkillFrontmatter, type SkillMdDerivedField } from "./skillMdParser";
import { SKILL_SKILL_MD, buildZip, classifySkillFile, deleteSkillFolder, parseSkillPackage, removeSkillZip, storeSkillZip, writeSkillFolder, type SkillPackageFile } from "./zipHandler";

export interface SkillPackageOverrides {
  name?: string;
  displayName?: string;
  description?: string;
  category?: string;
  icon?: string;
  triggers?: string[];
  autoInvoke?: boolean;
  tags?: string[];
  enabled?: boolean;
}

/** Coerce loose input (form JSON, agent tool arguments) into typed overrides. Unknown keys and wrong types are dropped. */
export function normalizeSkillOverrides(input: unknown): SkillPackageOverrides {
  const out: SkillPackageOverrides = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  const src = input as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
  const list = (v: unknown, max: number) => (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((x) => String(x).trim()).filter(Boolean).slice(0, max);

  const name = str(src.name).toLowerCase().replace(/^\//, "");
  if (name) out.name = name;
  const displayName = str(src.displayName);
  if (displayName) out.displayName = displayName;
  const description = str(src.description);
  if (description) out.description = description;
  const category = str(src.category).toLowerCase();
  if (category) out.category = category;
  const icon = str(src.icon);
  if (icon) out.icon = icon;
  if (src.triggers !== undefined) out.triggers = [...new Set(list(src.triggers, 30).map((t) => t.toLowerCase()))];
  if (src.tags !== undefined) out.tags = [...new Set(list(src.tags, 20).map((t) => t.toLowerCase()))];
  if (typeof src.autoInvoke === "boolean") out.autoInvoke = src.autoInvoke;
  if (typeof src.enabled === "boolean") out.enabled = src.enabled;
  return out;
}

export interface SkillPackageInspection {
  /** Folder the SKILL.md sits in inside the archive ("" when at the root). */
  root: string;
  fileCount: number;
  totalBytes: number;
  files: SkillFileEntry[];
  /** Resolved frontmatter (package values with derived defaults), or the raw values when the frontmatter has errors. */
  fields: Partial<SkillFrontmatter>;
  /** Frontmatter keys the package declares. */
  declared: string[];
  derived: SkillMdDerivedField[];
  warnings: string[];
  /** Problems that must be fixed before installing (name or description missing/invalid). */
  errors: Record<string, string>;
  skillMd: { raw: string; chars: number; bodyChars: number; truncated: boolean };
  /** A skill with this command name is already installed. */
  exists: { id: string; displayName: string; version: string; source: string; builtin: boolean; updatedAt: string } | null;
}

export const SKILL_MD_PREVIEW_CHARS = 6000;

/** Parse and validate a package without touching the database or disk. Throws AppError for unsafe/invalid archives. */
export function inspectSkillPackageBuffer(buffer: Buffer): Omit<SkillPackageInspection, "exists"> {
  const pkg = parseSkillPackage(buffer);
  const parsed = parseSkillMd(pkg.skillMdRaw);
  const { value, errors, warnings, derived } = validateSkillMd(parsed.data);
  const files: SkillFileEntry[] = pkg.files.map((f) => ({ path: f.path, size: f.size, type: classifySkillFile(f.path) })).sort((a, b) => a.path.localeCompare(b.path));

  let fields: Partial<SkillFrontmatter>;
  if (value) {
    fields = { ...value };
  } else {
    const name = typeof parsed.data.name === "string" ? parsed.data.name.trim().toLowerCase() : "";
    fields = {
      name,
      displayName: typeof parsed.data.displayName === "string" && parsed.data.displayName.trim() ? parsed.data.displayName.trim() : name ? deriveDisplayName(name) : "",
      description: typeof parsed.data.description === "string" ? parsed.data.description.trim() : "",
      category: "custom",
      icon: "puzzle",
      triggers: [],
      autoInvoke: false,
      enabled: true,
      tags: [],
      version: "1.0.0",
      author: "user",
    };
  }

  return {
    root: pkg.root,
    fileCount: files.length,
    totalBytes: files.reduce((n, f) => n + f.size, 0),
    files,
    fields,
    declared: Object.keys(parsed.data),
    derived: derived ?? [],
    warnings: warnings ?? [],
    errors: errors ?? {},
    skillMd: { raw: pkg.skillMdRaw.slice(0, SKILL_MD_PREVIEW_CHARS), chars: pkg.skillMdRaw.length, bodyChars: parsed.body.length, truncated: pkg.skillMdRaw.length > SKILL_MD_PREVIEW_CHARS },
  };
}

/** Inspect a package and check whether its command name is already taken. */
export async function inspectSkillPackage(buffer: Buffer): Promise<SkillPackageInspection> {
  const inspection = inspectSkillPackageBuffer(buffer);
  const existing = inspection.fields.name ? await db.skill.findUnique({ where: { name: inspection.fields.name } }) : null;
  return {
    ...inspection,
    exists: existing ? { id: existing.id, displayName: existing.displayName, version: existing.version, source: existing.source, builtin: existing.builtin, updatedAt: existing.updatedAt.toISOString() } : null,
  };
}

/**
 * Install (or, with `overwrite`, replace) a skill from a package. The overrides
 * are written into the SKILL.md that lands in the skill folder, so the file on
 * disk, the database row and the exported ZIP all carry the edited values.
 */
export async function installSkillPackage(
  buffer: Buffer,
  overrides: SkillPackageOverrides = {},
  opts: { overwrite?: boolean } = {},
): Promise<{ skill: Skill; warnings: string[]; derived: SkillMdDerivedField[]; created: boolean; fileCount: number }> {
  const pkg = parseSkillPackage(buffer);
  const edited = Object.keys(overrides).length > 0;
  const skillMdRaw = edited ? applySkillMdFields(pkg.skillMdRaw, { ...overrides }) : pkg.skillMdRaw;
  const parsed = parseSkillMd(skillMdRaw);
  const { value, errors, warnings, derived } = validateSkillMd(parsed.data);
  if (!value || errors) {
    const field = Object.keys(errors ?? {})[0];
    throw new AppError("INVALID_FRONTMATTER", errors?.[field] ?? "Invalid SKILL.md frontmatter.", { details: { fields: errors } });
  }
  if (!parsed.body.trim()) {
    throw new AppError("INVALID_FRONTMATTER", "SKILL.md has no instructions: add the skill prompt below the frontmatter.", { details: { fields: { systemPrompt: "The SKILL.md body is empty." } } });
  }

  const existing = await db.skill.findUnique({ where: { name: value.name } });
  if (existing?.builtin) {
    throw new AppError("CONFLICT", `"/${value.name}" is a built-in skill and cannot be replaced. Choose another command name.`, { details: { fields: { name: "This command belongs to a built-in skill." } } });
  }
  if (existing && !opts.overwrite) {
    throw new AppError("DUPLICATE_SKILL", `Skill "/${value.name}" is already installed.`, {
      details: { action: "overwrite", existing: { id: existing.id, displayName: existing.displayName, version: existing.version, source: existing.source, builtin: existing.builtin, updatedAt: existing.updatedAt.toISOString() } },
    });
  }

  const files: SkillPackageFile[] = pkg.files.map((f) => (f.path === SKILL_SKILL_MD ? { path: f.path, size: Buffer.byteLength(skillMdRaw), data: Buffer.from(skillMdRaw) } : f));
  const manifest = writeSkillFolder(value.name, files);
  // "Export ZIP" returns what was installed: the original bytes when nothing was edited, a rebuilt archive otherwise.
  const zipPath = storeSkillZip(value.name, skillMdRaw === pkg.skillMdRaw ? buffer : buildZip(files));
  const data = {
    name: value.name,
    displayName: value.displayName,
    description: value.description,
    systemPrompt: parsed.body,
    icon: value.icon,
    category: value.category,
    triggers: value.triggers,
    enabled: value.enabled,
    autoInvoke: value.autoInvoke,
    version: value.version,
    author: value.author,
    tags: value.tags,
    source: "upload",
    zipPath,
    files: toJson(manifest),
    skillMdRaw,
  };

  let skill: Skill;
  if (existing) {
    if (existing.name !== value.name) {
      deleteSkillFolder(existing.name);
      removeSkillZip(existing.zipPath);
    }
    skill = await db.skill.update({ where: { id: existing.id }, data });
  } else {
    skill = await db.skill.create({ data: { ...data, builtin: false } });
  }
  return { skill, warnings: warnings ?? [], derived: derived ?? [], created: !existing, fileCount: manifest.length };
}
