import { SKILL_NAME_REGEX } from "@/lib/utils";
import { SKILL_CATEGORIES, SKILL_DESCRIPTION_MAX } from "@/lib/skills/skillMdParser";
import { resolveIconName } from "@/lib/skills/icons";
import type { SkillInput } from "@/lib/ai/protocol";

export { SKILL_CATEGORIES };
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

const SEMVER = /^\d+\.\d+\.\d+([-+][\w.-]+)?$/;

/** Normalise + validate a skill payload (form, JSON import). Returns `{ value }` or `{ errors }`. */
export function validateSkill(input: Record<string, unknown>, { partial = false } = {}): { value?: Partial<SkillInput>; errors?: Record<string, string> } {
  const errors: Record<string, string> = {};
  const value: Partial<SkillInput> = {};

  if (input.name !== undefined || !partial) {
    const name = String(input.name ?? "").toLowerCase().trim();
    if (!SKILL_NAME_REGEX.test(name)) errors.name = "Use 2-48 lowercase letters, numbers and hyphens, starting with a letter or number.";
    else value.name = name;
  }
  if (input.displayName !== undefined || !partial) {
    const displayName = String(input.displayName ?? "").trim();
    if (displayName.length < 2 || displayName.length > 60) errors.displayName = "Display name must be 2-60 characters.";
    else value.displayName = displayName;
  }
  if (input.description !== undefined || !partial) {
    const description = String(input.description ?? "").trim();
    if (description.length < 10 || description.length > SKILL_DESCRIPTION_MAX) errors.description = `Describe the skill in 10-${SKILL_DESCRIPTION_MAX} characters.`;
    else value.description = description;
  }
  if (input.systemPrompt !== undefined || !partial) {
    const systemPrompt = String(input.systemPrompt ?? "").trim();
    if (systemPrompt.length < 40) errors.systemPrompt = "The system prompt needs at least 40 characters to be useful.";
    else if (systemPrompt.length > 60_000) errors.systemPrompt = "The system prompt is too long (max 60,000 characters).";
    else value.systemPrompt = systemPrompt;
  }
  if (input.icon !== undefined || !partial) {
    const icon = resolveIconName(String(input.icon ?? "puzzle"));
    value.icon = icon;
  }
  if (input.category !== undefined || !partial) {
    const category = String(input.category ?? "custom");
    if (!(SKILL_CATEGORIES as readonly string[]).includes(category)) errors.category = "Unknown category.";
    else value.category = category;
  }
  if (input.triggers !== undefined) {
    const raw = Array.isArray(input.triggers) ? input.triggers : [];
    const triggers = raw.map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 30);
    if (triggers.some((t) => t.length > 60)) errors.triggers = "Each trigger must be 60 characters or fewer.";
    else value.triggers = [...new Set(triggers)];
  }
  if (input.tags !== undefined) {
    const raw = Array.isArray(input.tags) ? input.tags : typeof input.tags === "string" ? String(input.tags).split(",") : [];
    const tags = raw.map((t) => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 20);
    if (tags.some((t) => t.length > 40)) errors.tags = "Each tag must be 40 characters or fewer.";
    else value.tags = [...new Set(tags)];
  }
  if (input.version !== undefined) {
    const version = String(input.version).trim();
    if (!SEMVER.test(version)) errors.version = "Use a semantic version such as 1.0.0.";
    else value.version = version;
  }
  if (input.author !== undefined) {
    const author = String(input.author).trim().slice(0, 60);
    value.author = author || "user";
  }
  if (input.source !== undefined) {
    if (input.source === "builtin" || input.source === "custom" || input.source === "upload") value.source = input.source;
    else errors.source = "source must be builtin, custom or upload.";
  }
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== "boolean") errors.enabled = "enabled must be a boolean.";
    else value.enabled = input.enabled;
  }
  if (input.autoInvoke !== undefined) {
    if (typeof input.autoInvoke !== "boolean") errors.autoInvoke = "autoInvoke must be a boolean.";
    else value.autoInvoke = input.autoInvoke;
  }

  if (Object.keys(errors).length > 0) return { errors };
  return { value };
}
