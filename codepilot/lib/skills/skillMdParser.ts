/**
 * SKILL.md parsing and validation (frontmatter + markdown body).
 *
 * Shared by prisma/seed.ts (run with tsx, no "@/" alias), the upload route and the
 * raw editor, so this file only uses relative imports.
 *
 * A package only has to declare `name` and `description` (the Agent Skills
 * convention). `displayName`, `category` and `icon` are filled with defaults and
 * reported as `derived` so the UI can offer them for review; the review step and
 * the agent can override any field through `applySkillMdFields`.
 */
import matter from "gray-matter";
import { SKILL_NAME_REGEX } from "../utils";
import { resolveIconName } from "./icons";

export const SKILL_CATEGORIES = ["analysis", "generation", "refactor", "docs", "debug", "custom"] as const;
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

/** Fields a SKILL.md must declare. */
export const SKILL_MD_REQUIRED = ["name", "description"] as const;
export type SkillMdRequiredField = (typeof SKILL_MD_REQUIRED)[number];

/** Fields that are derived (from `name`, or defaulted) when the package omits them. */
export const SKILL_MD_DERIVABLE = ["displayName", "category", "icon"] as const;
export type SkillMdDerivedField = (typeof SKILL_MD_DERIVABLE)[number];

export const SKILL_MD_MAX_BYTES = 256 * 1024;
/** Matches the Agent Skills specification (description up to 1024 characters). */
export const SKILL_DESCRIPTION_MAX = 1024;
export const SKILL_DISPLAY_NAME_MAX = 60;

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
  /** Fields that were missing and filled with a default. */
  derived?: SkillMdDerivedField[];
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

const DISPLAY_NAME_ACRONYMS: Record<string, string> = {
  ai: "AI", api: "API", cli: "CLI", cpu: "CPU", css: "CSS", csv: "CSV", git: "Git", html: "HTML", http: "HTTP", js: "JS", json: "JSON", llm: "LLM", md: "MD", next: "Next", node: "Node", pdf: "PDF", python: "Python", react: "React", sql: "SQL", svg: "SVG", ts: "TS", tts: "TTS", ui: "UI", url: "URL", ux: "UX", yaml: "YAML",
};

/** "stick-figure" -> "Stick Figure", "js-review" -> "JS Review", "kopi_landing" -> "Kopi Landing". */
export function deriveDisplayName(name: string): string {
  const words = name
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => DISPLAY_NAME_ACRONYMS[word] ?? word.charAt(0).toUpperCase() + word.slice(1));
  return words.join(" ").slice(0, SKILL_DISPLAY_NAME_MAX) || "New skill";
}

/**
 * Validate frontmatter. `name` and `description` are hard requirements; a missing
 * `displayName` is derived from the name, a missing or unknown `category` becomes
 * "custom" and a missing or unknown `icon` becomes "puzzle" (each with a warning).
 * Pass `{ derive: false }` to treat those three as errors instead.
 */
export function validateSkillMd(data: Record<string, unknown>, opts: { derive?: boolean } = {}): SkillMdValidation {
  const derive = opts.derive !== false;
  const errors: Record<string, string> = {};
  const warnings: string[] = [];
  const derived: SkillMdDerivedField[] = [];

  const name = asString(data.name).toLowerCase();
  if (!name) errors.name = "Missing required field: name";
  else if (!SKILL_NAME_REGEX.test(name)) errors.name = "name must be 2-48 lowercase letters, numbers or hyphens.";

  let displayName = asString(data.displayName);
  if (displayName.length > SKILL_DISPLAY_NAME_MAX) errors.displayName = `displayName must be ${SKILL_DISPLAY_NAME_MAX} characters or fewer.`;
  else if (!displayName) {
    if (!derive) errors.displayName = "Missing required field: displayName";
    else if (name && !errors.name) {
      displayName = deriveDisplayName(name);
      derived.push("displayName");
      warnings.push(`displayName was missing; set it to "${displayName}" from the command name.`);
    }
  }

  const description = asString(data.description);
  if (!description) errors.description = "Missing required field: description";
  else if (description.length > SKILL_DESCRIPTION_MAX) errors.description = `description must be ${SKILL_DESCRIPTION_MAX} characters or fewer.`;

  const declaredCategory = asString(data.category).toLowerCase();
  let category = declaredCategory as SkillCategory;
  if (!declaredCategory) {
    if (!derive) errors.category = "Missing required field: category";
    else {
      category = "custom";
      derived.push("category");
      warnings.push('category was missing; set to "custom".');
    }
  } else if (!(SKILL_CATEGORIES as readonly string[]).includes(declaredCategory)) {
    if (!derive) errors.category = `category must be one of: ${SKILL_CATEGORIES.join(", ")}.`;
    else {
      category = "custom";
      derived.push("category");
      warnings.push(`Unknown category "${declaredCategory}"; set to "custom".`);
    }
  }

  const rawIcon = asString(data.icon);
  let icon = "puzzle";
  if (!rawIcon) {
    if (!derive) errors.icon = "Missing required field: icon";
    else {
      derived.push("icon");
      warnings.push('icon was missing; set to "puzzle".');
    }
  } else {
    icon = resolveIconName(rawIcon);
    if (icon !== rawIcon.toLowerCase() && icon === "puzzle") warnings.push(`Unknown icon "${rawIcon}", using "puzzle".`);
  }

  if (Object.keys(errors).length > 0) return { errors, warnings, derived };

  const value: SkillFrontmatter = {
    name,
    displayName,
    description,
    version: asString(data.version) || "1.0.0",
    author: asString(data.author) || "user",
    category,
    icon,
    triggers: asStringList(data.triggers),
    autoInvoke: data.autoInvoke === true,
    enabled: data.enabled !== false,
    tags: asStringList(data.tags),
  };
  return { value, warnings, derived };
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

/**
 * Return `raw` with the given frontmatter fields replaced (unknown keys such as
 * `license` or `allowed-tools` are kept). The body is untouched.
 */
export function applySkillMdFields(raw: string, fields: Record<string, unknown>): string {
  const parsed = parseSkillMd(raw);
  const next: Record<string, unknown> = { ...parsed.data };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) next[key] = value;
  }
  return stringifySkillMd(next, parsed.body);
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
