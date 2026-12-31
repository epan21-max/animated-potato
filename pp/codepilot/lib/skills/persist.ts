/**
 * Keep the database row, the SKILL.md document and the folder on disk in sync.
 * Every write goes through here: form edits, JSON import, raw editing and ZIP upload.
 */
import { db } from "@/lib/db";
import type { Skill } from "@prisma/client";
import { AppError } from "@/lib/errors";
import type { SkillFileEntry } from "@/lib/ai/protocol";
import { jsonArray, toJson } from "@/lib/utils";
import { buildSkillMd, parseSkillMd, stringifySkillMd, validateSkillMd } from "./skillMdParser";
import { readSkillFolder, writeSkillFolder, deleteSkillFolder, removeSkillZip, storeSkillZip } from "./zipHandler";
import type { SkillInput } from "@/lib/ai/protocol";

type SkillData = Partial<SkillInput>;

/** Merge validated form fields into a SKILL.md document, keeping fields the form does not touch. */
function rawFromFields(existing: Skill | null, data: SkillData): string {
  const base: Record<string, unknown> = existing
    ? { ...parseSkillMd(existing.skillMdRaw || "").data, name: existing.name, displayName: existing.displayName, description: existing.description, version: existing.version, author: existing.author, category: existing.category, icon: existing.icon, triggers: jsonArray(existing.triggers), autoInvoke: existing.autoInvoke, enabled: existing.enabled, tags: jsonArray(existing.tags) }
    : {};
  const next: Record<string, unknown> = { ...base };
  for (const key of ["name", "displayName", "description", "version", "author", "category", "icon", "triggers", "autoInvoke", "enabled", "tags"] as const) {
    if (data[key] !== undefined) next[key] = data[key];
  }
  return stringifySkillMd(next, data.systemPrompt ?? existing?.systemPrompt ?? "");
}

/** Ensure the skill folder exists on disk (form-created skills get a SKILL.md; uploaded ones keep their package). */
async function ensureFolder(skill: Skill, overwrite = false) {
  if (overwrite || readSkillFolder(skill.name).length === 0) {
    const raw = skill.skillMdRaw || buildSkillMd({ name: skill.name, displayName: skill.displayName, description: skill.description, icon: skill.icon, category: skill.category, systemPrompt: skill.systemPrompt, triggers: jsonArray(skill.triggers), autoInvoke: skill.autoInvoke, enabled: skill.enabled, version: skill.version, author: skill.author, tags: jsonArray(skill.tags) });
    const files = [{ path: "SKILL.md", size: Buffer.byteLength(raw), data: Buffer.from(raw) }];
    const manifest = writeSkillFolder(skill.name, files);
    await db.skill.update({ where: { id: skill.id }, data: { files: toJson(manifest) } });
    return manifest;
  }
  return jsonArray<SkillFileEntry>(skill.files);
}

export async function createSkill(data: SkillData, opts: { source: "custom" | "upload"; files?: { path: string; size: number; data: Buffer }[]; zipBuffer?: Buffer }): Promise<Skill> {
  if (!data.name || !data.displayName || !data.description || !data.systemPrompt || !data.icon || !data.category) {
    throw new AppError("BAD_REQUEST", "name, displayName, description, systemPrompt, icon and category are required.");
  }
  const clash = await db.skill.findUnique({ where: { name: data.name } });
  if (clash) throw new AppError("CONFLICT", `A skill named "/${data.name}" already exists.`, { details: { fields: { name: "This name is already taken." } } });

  const skillMdRaw =
    opts.files?.find((f) => f.path === "SKILL.md")?.data.toString("utf8") ??
    buildSkillMd({ name: data.name, displayName: data.displayName, description: data.description, icon: data.icon, category: data.category, systemPrompt: data.systemPrompt, triggers: data.triggers ?? [], autoInvoke: data.autoInvoke ?? false, enabled: data.enabled ?? true, version: data.version, author: data.author, tags: data.tags });
  const files = opts.files?.length ? opts.files : [{ path: "SKILL.md", size: Buffer.byteLength(skillMdRaw), data: Buffer.from(skillMdRaw) }];
  const manifest = writeSkillFolder(data.name, files);
  const zipPath = opts.zipBuffer ? storeSkillZip(data.name, opts.zipBuffer) : null;

  return db.skill.create({
    data: {
      name: data.name,
      displayName: data.displayName,
      description: data.description,
      systemPrompt: data.systemPrompt,
      icon: data.icon,
      category: data.category,
      triggers: data.triggers ?? [],
      enabled: data.enabled ?? true,
      autoInvoke: data.autoInvoke ?? false,
      builtin: false,
      version: data.version ?? "1.0.0",
      author: data.author ?? (opts.source === "upload" ? "upload" : "user"),
      source: opts.source,
      tags: data.tags ?? [],
      zipPath,
      files: toJson(manifest),
      skillMdRaw,
    },
  });
}

/** Partial update from the Edit tab or JSON import. The SKILL.md document is regenerated and rewritten to disk. */
export async function updateSkill(id: string, data: SkillData): Promise<Skill> {
  const existing = await db.skill.findUnique({ where: { id } });
  if (!existing) throw new AppError("NOT_FOUND", "Skill not found.");
  if (data.name && data.name !== existing.name) {
    const clash = await db.skill.findUnique({ where: { name: data.name } });
    if (clash) throw new AppError("CONFLICT", `A skill named "/${data.name}" already exists.`);
  }
  const raw = rawFromFields(existing, data);
  const parsed = parseSkillMd(raw);
  const nameChanged = data.name !== undefined && data.name !== existing.name;

  const updated = await db.skill.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.systemPrompt !== undefined ? { systemPrompt: data.systemPrompt } : {}),
      ...(data.icon !== undefined ? { icon: data.icon } : {}),
      ...(data.category !== undefined ? { category: data.category } : {}),
      ...(data.triggers !== undefined ? { triggers: data.triggers } : {}),
      ...(data.tags !== undefined ? { tags: data.tags } : {}),
      ...(data.version !== undefined ? { version: data.version } : {}),
      ...(data.author !== undefined ? { author: data.author } : {}),
      ...(data.source !== undefined ? { source: data.source } : {}),
      ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
      ...(data.autoInvoke !== undefined ? { autoInvoke: data.autoInvoke } : {}),
      skillMdRaw: raw,
      systemPrompt: data.systemPrompt !== undefined ? data.systemPrompt : parsed.body,
    },
  });

  // Keep the folder in step: rename when the command changed, rewrite SKILL.md inside it.
  const folder = readSkillFolder(existing.name);
  const files = folder.map((f) => (f.path === "SKILL.md" ? { path: f.path, size: Buffer.byteLength(raw), data: Buffer.from(raw) } : f));
  if (files.length === 0) files.push({ path: "SKILL.md", size: Buffer.byteLength(raw), data: Buffer.from(raw) });
  const manifest = writeSkillFolder(updated.name, files);
  if (nameChanged) {
    deleteSkillFolder(existing.name);
    if (existing.zipPath) {
      removeSkillZip(existing.zipPath);
      await db.skill.update({ where: { id }, data: { zipPath: null } });
    }
  }
  return db.skill.update({ where: { id }, data: { files: toJson(manifest) } });
}

/** Raw tab: parse the edited SKILL.md, validate it, then update the row and the file on disk. */
export async function updateSkillFromRaw(id: string, raw: string): Promise<{ skill: Skill; warnings: string[] }> {
  const existing = await db.skill.findUnique({ where: { id } });
  if (!existing) throw new AppError("NOT_FOUND", "Skill not found.");
  const parsed = parseSkillMd(raw);
  const { value, errors, warnings } = validateSkillMd(parsed.data);
  if (!value || errors) {
    const field = Object.keys(errors ?? {})[0];
    throw new AppError("INVALID_FRONTMATTER", errors?.[field] ?? "Invalid SKILL.md frontmatter.", { details: { fields: errors } });
  }
  if (value.name !== existing.name) {
    const clash = await db.skill.findUnique({ where: { name: value.name } });
    if (clash) throw new AppError("DUPLICATE_SKILL", `Skill "${value.name}" already exists`, { details: { action: "reject" } });
  }
  const nameChanged = value.name !== existing.name;
  const files = readSkillFolder(existing.name).map((f) => (f.path === "SKILL.md" ? { path: f.path, size: Buffer.byteLength(raw), data: Buffer.from(raw) } : f));
  if (!files.some((f) => f.path === "SKILL.md")) files.push({ path: "SKILL.md", size: Buffer.byteLength(raw), data: Buffer.from(raw) });
  const manifest = writeSkillFolder(value.name, files);
  if (nameChanged) {
    deleteSkillFolder(existing.name);
    removeSkillZip(existing.zipPath);
  }
  const skill = await db.skill.update({
    where: { id },
    data: {
      name: value.name,
      displayName: value.displayName,
      description: value.description,
      icon: value.icon,
      category: value.category,
      triggers: value.triggers,
      autoInvoke: value.autoInvoke,
      enabled: value.enabled,
      version: value.version,
      author: value.author,
      tags: value.tags,
      systemPrompt: parsed.body,
      skillMdRaw: raw,
      files: toJson(manifest),
      zipPath: nameChanged ? null : existing.zipPath,
    },
  });
  return { skill, warnings: warnings ?? [] };
}

export async function deleteSkill(id: string) {
  const existing = await db.skill.findUnique({ where: { id } });
  if (!existing) throw new AppError("NOT_FOUND", "Skill not found.");
  await db.skill.delete({ where: { id } });
  deleteSkillFolder(existing.name);
  removeSkillZip(existing.zipPath);
}

export { ensureFolder };
