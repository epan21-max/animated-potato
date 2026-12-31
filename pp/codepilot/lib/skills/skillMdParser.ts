/**
 * SKILL.md parsing and validation (frontmatter + markdown body).
 *
 * Shared by prisma/seed.ts (run with tsx, no "@/" alias), the upload route and the
 * raw editor, so this file only uses relative imports.
 */
import matter from "gray-matter";
import { SKILL_NAME_REGEX } from "../utils";
import { resolveIconName } from "./icons";

export const SKILL_CATEGORIES = ["analysis", "generation", "refactor", "docs", "debug", "custom"] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

/** Fields every SKILL.md must declare. */
export const SKILL_MD_REQUIRED = ["name", "displayName", "description", "category", "icon"] as const;
export type SkillMdRequiredField = (typeof SKILL_MD_REQUIRED)[number];

export const SKILL_MD_MAX_BYTES = 256 * 1024;

export interface SkillFrontmatter {
  name: string;
  displayName: string;
  description: string;
  version: string;
  author: string;
  category: SkillCategory;
  icon: string;
  triggers: string[];
  autoInvoke: boolean;
  enabled: boolean;
  tags: string[];
}

export interface ParsedSkillMd {
  data: Record<string, unknown>;
  body: string;
  raw: string;
}

export interface SkillMdValidation {
  value?: SkillFrontmatter;
  errors?: Record<string, string>;
  warnings?: string[];
}

export function parseSkillMd(raw: string): ParsedSkillMd {
  const parsed = matter(raw);
  return { data: parsed.data as Record<string, unknown>, body: parsed.content.replace(/^\s*\n/, ""), raw };
}

function asString(v: unknown): string {
  return typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
}

function asStringList(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return [...new Set(list.map((x) => asString(x).toLowerCase()).filter(Boolean))].slice(0, 30);
}

/**
 * Validate frontmatter against the required fields. Unknown icons fall back to `puzzle`
 * with a warning (they are cosmetic); everything else is a hard error.
 */
export function validateSkillMd(data: Record<string, unknown>): SkillMdValidation {
  const errors: Record<string, string> = {};
  const warnings: string[] = [];

  const name = asString(data.name).toLowerCase();
  if (!name) errors.name = "Missing required field: name";
  else if (!SKILL_NAME_REGEX.test(name)) errors.name = "name must be 2-48 lowercase letters, numbers or hyphens.";

  const displayName = asString(data.displayName);
  if (!displayName) errors.displayName = "Missing required field: displayName";
  else if (displayName.length > 60) errors.displayName = "displayName must be 60 characters or fewer.";

  const description = asString(data.description);
  if (!description) errors.description = "Missing required field: description";
  else if (description.length > 300) errors.description = "description must be 300 characters or fewer.";

  const category = asString(data.category).toLowerCase();
  if (!category) errors.category = "Missing required field: category";
  else if (!(SKILL_CATEGORIES as readonly string[]).includes(category)) errors.category = `category must be one of: ${SKILL_CATEGORIES.join(", ")}.`;

  const rawIcon = asString(data.icon);
  let icon = "puzzle";
  if (!rawIcon) errors.icon = "Missing required field: icon";
  else {
    icon = resolveIconName(rawIcon);
    if (icon !== rawIcon.toLowerCase() && icon === "puzzle") warnings.push(`Unknown icon "${rawIcon}", using "puzzle".`);
  }

  if (Object.keys(errors).length > 0) return { errors, warnings };

  const value: SkillFrontmatter = {
    name,
    displayName,
    description,
    version: asString(data.version) || "1.0.0",
    author: asString(data.author) || "user",
    category: category as SkillCategory,
    icon,
    triggers: asStringList(data.triggers),
    autoInvoke: data.autoInvoke === true,
    enabled: data.enabled !== false,
    tags: asStringList(data.tags),
  };
  return { value, warnings };
}

/** Serialize frontmatter + body back into a SKILL.md document. */
export function stringifySkillMd(frontmatter: Record<string, unknown>, body: string): string {
  const ordered: Record<string, unknown> = {};
  for (const key of ["name", "displayName", "description", "version", "author", "category", "icon", "triggers", "autoInvoke", "enabled", "tags"]) {
    if (frontmatter[key] !== undefined) ordered[key] = frontmatter[key];
  }
  for (const [k, v] of Object.entries(frontmatter)) {
    if (ordered[k] === undefined) ordered[k] = v;
  }
  return matter.stringify(`\n${body.trim()}\n`, ordered).trimStart();
}

/** Build a complete SKILL.md from structured fields (used when a skill is created through the form). */
export function buildSkillMd(input: {
  name: string;
  displayName: string;
  description: string;
  icon: string;
  category: string;
  systemPrompt: string;
  triggers: string[];
  autoInvoke: boolean;
  enabled: boolean;
  version?: string;
  author?: string;
  tags?: string[];
}): string {
  return stringifySkillMd(
    {
      name: input.name,
      displayName: input.displayName,
      description: input.description,
      version: input.version ?? "1.0.0",
      author: input.author ?? "user",
      category: input.category,
      icon: input.icon,
      ...(input.triggers.length ? { triggers: input.triggers } : {}),
      autoInvoke: input.autoInvoke,
      ...(input.enabled ? {} : { enabled: false }),
      ...(input.tags?.length ? { tags: input.tags } : {}),
    },
    input.systemPrompt,
  );
}
