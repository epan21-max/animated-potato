/**
 * Skill management tools: let the agent create, inspect, update and remove
 * skills (the same store the /skills page uses), install a skill package from a
 * ZIP the user attached to the chat, and inject a skill's prompt into the
 * running conversation.
 */
import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import type { ChatFile } from "@prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { UPLOADS_DIR, fromDataRelative } from "@/lib/data-dir";
import { listSkills, toSkillRecord } from "@/lib/skills/registry";
import { createSkill, deleteSkill, updateSkill } from "@/lib/skills/persist";
import { SKILL_CATEGORIES, SKILL_DESCRIPTION_MAX, SKILL_DISPLAY_NAME_MAX } from "@/lib/skills/skillMdParser";
import { inspectSkillPackage, installSkillPackage, normalizeSkillOverrides, SKILL_MD_PREVIEW_CHARS } from "@/lib/skills/install";
import { parseSkillPackage } from "@/lib/skills/zipHandler";
import { SKILL_ICON_NAMES } from "@/lib/skills/icons";
import { defineTool } from "@/lib/agent/define";
import type { AgentContext, ToolResult } from "@/lib/agent/types";

export const SKILL_NAME_SCHEMA = z.string().min(2).max(48).regex(/^[a-z0-9][a-z0-9-]*$/, "lowercase letters, digits and hyphens");

function summary(skill: Awaited<ReturnType<typeof toSkillRecord>>) {
  return { id: skill.id, name: skill.name, displayName: skill.displayName, description: skill.description, icon: skill.icon, category: skill.category, enabled: skill.enabled, autoInvoke: skill.autoInvoke, triggers: skill.triggers, builtin: skill.builtin, command: `/${skill.name}` };
}

async function findSkill(query: string) {
  const all = await listSkills();
  const q = query.trim().toLowerCase().replace(/^\//, "");
  return all.find((s) => s.id === q || s.name === q) ?? all.find((s) => s.name.includes(q) || s.displayName.toLowerCase().includes(q)) ?? null;
}

/**
 * Locate a ZIP attachment of this conversation and read its bytes. Only files
 * that belong to the conversation may be inspected, and only from the uploads
 * folder, so a crafted file id cannot read arbitrary paths.
 */
async function resolvePackageFile(fileId: string | undefined, conversationId: string): Promise<{ error: string; available: { id: string; filename: string }[] } | { row: ChatFile; buffer: Buffer }> {
  const where = { conversationId, kind: "zip" } as const;
  const row = fileId ? await db.chatFile.findFirst({ where: { ...where, id: fileId } }) : (await db.chatFile.findMany({ where, orderBy: { createdAt: "desc" }, take: 1 }))[0];
  if (!row) {
    const available = await db.chatFile.findMany({ where, orderBy: { createdAt: "desc" }, take: 10, select: { id: true, filename: true } });
    return {
      available,
      error:
        available.length === 0
          ? "This conversation has no ZIP attachment. Ask the user to attach the skill package (.zip) to a message first."
          : `No ZIP attachment with id "${fileId}" in this conversation. Available ZIP attachments: ${available.map((f) => `${f.filename} (id ${f.id})`).join(", ")}.`,
    };
  }
  const abs = fromDataRelative(row.path);
  if (!abs.startsWith(UPLOADS_DIR()) || !existsSync(abs)) {
    return { available: [], error: `The uploaded file "${row.filename}" is no longer available on disk. Ask the user to attach it again.` };
  }
  return { row, buffer: readFileSync(abs) };
}

/** Map an AppError from the package parser to a tool result (keeps the code so the agent can tell "not a package" from "bad frontmatter"). */
function packageError(err: unknown): ToolResult {
  if (err instanceof AppError) return { ok: false, error: err.message, code: err.code, ...(err.details?.fields ? { fields: err.details.fields as Record<string, string> } : {}) };
  return { ok: false, error: err instanceof Error ? err.message : "Could not read the package." };
}

export const listSkillsTool = defineTool({
  name: "list_skills",
  description: "List every installed skill with its command name, description and whether it is enabled. Call this before create_skill to avoid duplicate names.",
  category: "skill",
  parameters: z.object({}),
  readOnly: true,
  handler: async (_args, ctx: AgentContext): Promise<ToolResult> => {
    const skills = await listSkills();
    return { ok: true, count: skills.length, skills: skills.map(summary), note: "Skills are invoked in chat by typing /<name>." };
  },
});

export const getSkillTool = defineTool({
  name: "get_skill",
  description: "Get one skill's full definition (system prompt, triggers, files) by name or id.",
  category: "skill",
  parameters: z.object({ name: z.string().min(1).describe("Skill name (with or without the leading slash) or id.") }),
  readOnly: true,
  handler: async ({ name }, ctx): Promise<ToolResult> => {
    const skill = await findSkill(name);
    if (!skill) return { ok: false, error: `No skill named "${name}".` };
    const { skillMdRaw, ...rest } = skill;
    return { ok: true, skill: { ...summary(skill), version: rest.version, author: rest.author, tags: rest.tags, files: rest.files.map((f) => ({ path: f.path, type: f.type, size: f.size })), systemPrompt: rest.systemPrompt } };
  },
});

export const createSkillTool = defineTool({
  name: "create_skill",
  description: "Create a new skill that can be invoked via /<name> in chat. Use when the user asks to add a new capability or a reusable prompt. The system prompt must be complete, specific instructions (at least 50 characters).",
  category: "skill",
  parameters: z.object({
    name: SKILL_NAME_SCHEMA.describe("Command name, e.g. \"js-review\". Invoked as /js-review."),
    displayName: z.string().min(2).max(SKILL_DISPLAY_NAME_MAX).describe("Human-readable name, e.g. \"JS Reviewer\"."),
    description: z.string().min(10).max(SKILL_DESCRIPTION_MAX).describe("What the skill does, in one or two sentences."),
    systemPrompt: z.string().min(50).max(60_000).describe("Full instructions the model follows when the skill is active."),
    icon: z.enum(SKILL_ICON_NAMES).optional().describe("Lucide icon name; defaults to \"puzzle\"."),
    category: z.enum(SKILL_CATEGORIES).optional().describe("Skill category; defaults to \"custom\"."),
    triggers: z.array(z.string().max(60)).max(30).optional().describe("Phrases that auto-invoke the skill when the classifier matches them."),
    autoInvoke: z.boolean().optional().describe("Allow the classifier to invoke the skill automatically (default false)."),
    tags: z.array(z.string().max(40)).max(20).optional(),
  }),
  handler: async (args, ctx): Promise<ToolResult> => {
    const existing = await db.skill.findUnique({ where: { name: args.name } });
    if (existing) return { ok: false, error: `A skill named "/${args.name}" already exists. Use update_skill to change it, or pick another name.` };
    const skill = await createSkill(
      { name: args.name, displayName: args.displayName, description: args.description, systemPrompt: args.systemPrompt, icon: args.icon ?? "puzzle", category: args.category ?? "custom", triggers: args.triggers ?? [], autoInvoke: args.autoInvoke ?? false, enabled: true, tags: args.tags ?? [] },
      { source: "custom" },
    );
    ctx.log("skill created", { name: skill.name });
    return { ok: true, created: true, skill: summary(toSkillRecord(skill)), message: `Skill "/${skill.name}" created. The user can now type /${skill.name} in chat.` };
  },
});

export const updateSkillTool = defineTool({
  name: "update_skill",
  description: "Update an existing skill (any subset of its fields). Identify it by name or id.",
  category: "skill",
  parameters: z.object({
    name: z.string().min(1).describe("Name or id of the skill to update."),
    displayName: z.string().min(2).max(SKILL_DISPLAY_NAME_MAX).optional(),
    description: z.string().min(10).max(SKILL_DESCRIPTION_MAX).optional(),
    systemPrompt: z.string().min(50).max(60_000).optional(),
    icon: z.enum(SKILL_ICON_NAMES).optional(),
    category: z.enum(SKILL_CATEGORIES).optional(),
    triggers: z.array(z.string().max(60)).max(30).optional(),
    autoInvoke: z.boolean().optional(),
    tags: z.array(z.string().max(40)).max(20).optional(),
    newName: SKILL_NAME_SCHEMA.optional().describe("Rename the command (changes /<name>)."),
  }),
  handler: async ({ newName, ...args }, ctx): Promise<ToolResult> => {
    const skill = await findSkill(args.name);
    if (!skill) return { ok: false, error: `No skill named "${args.name}".` };
    const { name: _lookup, ...fields } = args;
    const patch: Record<string, unknown> = { ...fields };
    if (newName) patch.name = newName;
    if (Object.keys(patch).length === 0) return { ok: false, error: "Nothing to update: provide at least one field." };
    const updated = await updateSkill(skill.id, patch);
    ctx.log("skill updated", { name: updated.name });
    return { ok: true, updated: true, skill: summary(toSkillRecord(updated)) };
  },
});

export const deleteSkillTool = defineTool({
  name: "delete_skill",
  description: "Permanently delete a skill and its files. Destructive: the user must confirm.",
  category: "skill",
  parameters: z.object({ name: z.string().min(1).describe("Name or id of the skill to delete.") }),
  dangerous: true,
  handler: async ({ name }, ctx): Promise<ToolResult> => {
    const skill = await findSkill(name);
    if (!skill) return { ok: false, error: `No skill named "${name}".` };
    if (skill.builtin) return { ok: false, error: `"/${skill.name}" is a built-in skill and cannot be deleted. Disable it with toggle_skill instead.` };
    await deleteSkill(skill.id);
    ctx.log("skill deleted", { name: skill.name });
    return { ok: true, deleted: true, name: skill.name };
  },
});

export const toggleSkillTool = defineTool({
  name: "toggle_skill",
  description: "Enable or disable a skill. Disabled skills stay installed but cannot be invoked or auto-matched.",
  category: "skill",
  parameters: z.object({ name: z.string().min(1), enabled: z.boolean().describe("true to enable, false to disable.") }),
  handler: async ({ name, enabled }, ctx): Promise<ToolResult> => {
    const skill = await findSkill(name);
    if (!skill) return { ok: false, error: `No skill named "${name}".` };
    const updated = await updateSkill(skill.id, { enabled });
    ctx.log("skill toggled", { name: updated.name, enabled });
    return { ok: true, skill: summary(toSkillRecord(updated)) };
  },
});

export const invokeSkillTool = defineTool({
  name: "invoke_skill",
  description: "Activate a skill for the rest of this run: its system prompt is injected into the conversation and applies to your following answers. Use when the user asks you to \"use\" or \"run\" a skill.",
  category: "skill",
  parameters: z.object({ name: z.string().min(1).describe("Name of the skill to activate.") }),
  readOnly: true,
  handler: async ({ name }, ctx): Promise<ToolResult> => {
    const skill = await findSkill(name);
    if (!skill) return { ok: false, error: `No skill named "${name}".` };
    if (!skill.enabled) return { ok: false, error: `"/${skill.name}" is disabled. Enable it with toggle_skill first.` };
    ctx.addSystemMessage(`# Active skill: ${skill.displayName} (/${skill.name})\nApply the following instructions to the user's requests for the rest of this conversation:\n${skill.systemPrompt.trim()}`);
    return { ok: true, invoked: skill.name, displayName: skill.displayName, message: `Skill "/${skill.name}" is now active.` };
  },
});

export const FILE_ID_PARAM = z.string().min(1).optional().describe("The id attribute of the <attached_zip> tag in the user's message. Omit it to use the most recent ZIP attachment of this conversation.");

/**
 * Inspect a ZIP attachment as a skill package: lists the files, returns the
 * SKILL.md (frontmatter + prompt) and the values that would be installed, so the
 * agent can describe the skill and decide what to override before installing.
 */
export const inspectSkillPackageTool = defineTool({
  name: "inspect_skill_package",
  description: "Inspect a ZIP attachment that may be a skill package: list its files, read its SKILL.md and return the values that would be installed (name, displayName, description, category, icon) including fields that had to be derived. Call this before install_skill so you can tell the user what the skill does and propose a display name, command and description. Pass path to read one text file of the package.",
  category: "skill",
  parameters: z.object({
    fileId: FILE_ID_PARAM,
    path: z.string().max(200).optional().describe("Package-relative path of a file to read, e.g. \"engine/make.sh\". Omit to inspect the package as a whole."),
    offset: z.number().int().min(0).optional().describe("Character offset for long text files (continue where the previous result ended)."),
  }),
  readOnly: true,
  handler: async ({ fileId, path, offset }, ctx): Promise<ToolResult> => {
    const found = await resolvePackageFile(fileId, ctx.conversationId);
    if ("error" in found) return { ok: false, error: found.error, available: found.available };

    if (path) {
      try {
        const pkg = parseSkillPackage(found.buffer);
        const wanted = path.replace(/^\/+/, "");
        const file = pkg.files.find((f) => f.path === wanted) ?? pkg.files.find((f) => f.path.toLowerCase().endsWith(wanted.toLowerCase()));
        if (!file) return { ok: false, error: `The package has no file "${path}".`, files: pkg.files.map((f) => f.path).slice(0, 100) };
        if (file.data.subarray(0, 2048).includes(0)) return { ok: true, path: file.path, size: file.size, binary: true, note: "Binary file: its content cannot be read as text." };
        const text = file.data.toString("utf8");
        const start = Math.min(offset ?? 0, text.length);
        const content = text.slice(start, start + SKILL_MD_PREVIEW_CHARS);
        return { ok: true, path: file.path, size: file.size, chars: text.length, content, truncated: start + content.length < text.length, nextOffset: start + content.length };
      } catch (err) {
        return packageError(err);
      }
    }

    try {
      const inspection = await inspectSkillPackage(found.buffer);
      const { name, displayName, description, category, icon, triggers, autoInvoke, tags, version, author } = inspection.fields;
      ctx.log("skill package inspected", { fileId: found.row.id, filename: found.row.filename, name, files: inspection.fileCount });
      return {
        ok: true,
        fileId: found.row.id,
        filename: found.row.filename,
        fields: { name, displayName, description, category, icon, triggers: triggers ?? [], autoInvoke: autoInvoke ?? false, tags: tags ?? [], version, author },
        declared: inspection.declared,
        derived: inspection.derived,
        warnings: inspection.warnings,
        errors: inspection.errors,
        exists: inspection.exists,
        note: inspection.exists ? `A skill "/${inspection.exists.displayName}" is already installed under this command; installing replaces it (install_skill needs overwrite:true, with the user's consent).` : undefined,
        next: "Call install_skill with this fileId to install it. Pass name, displayName or description to change what the package declares; pass overwrite:true only when the user agrees to replace an installed skill.",
        fileCount: inspection.fileCount,
        totalBytes: inspection.totalBytes,
        files: inspection.files.slice(0, 60).map((f) => `${f.path} (${f.type}, ${f.size} bytes)`),
        skillMd: inspection.skillMd,
      };
    } catch (err) {
      const result = packageError(err);
      if (result.code === "INVALID_ZIP") result.note = "This ZIP is not a skill package (no SKILL.md). Tell the user, or offer to create a skill from its contents with create_skill.";
      return result;
    }
  },
});

/** Install a skill package (ZIP attachment with a SKILL.md) with optional overrides for the declared fields. */
export const installSkillTool = defineTool({
  name: "install_skill",
  description: "Install a skill package (a ZIP attachment containing SKILL.md) into CodePilot. Inspect it with inspect_skill_package first. You may override name (the /command), displayName, description, category and icon; every other file of the package (scripts, templates, assets) is installed unchanged. Nothing in the package is executed.",
  category: "skill",
  parameters: z.object({
    fileId: FILE_ID_PARAM,
    name: SKILL_NAME_SCHEMA.optional().describe("Command name; the skill is invoked as /<name>. Defaults to the package's name."),
    displayName: z.string().min(2).max(SKILL_DISPLAY_NAME_MAX).optional().describe("Human-readable name shown in the skill list."),
    description: z.string().min(10).max(SKILL_DESCRIPTION_MAX).optional().describe("What the skill does; shown in the slash menu and used for auto-invocation."),
    icon: z.enum(SKILL_ICON_NAMES).optional(),
    category: z.enum(SKILL_CATEGORIES).optional(),
    triggers: z.array(z.string().max(60)).max(30).optional(),
    autoInvoke: z.boolean().optional(),
    tags: z.array(z.string().max(40)).max(20).optional(),
    overwrite: z.boolean().optional().describe("Replace an already installed skill that uses the same command name. Requires the user's consent."),
  }),
  dangerous: (args) => args.overwrite === true,
  handler: async (args, ctx): Promise<ToolResult> => {
    const { overwrite, fileId, ...fields } = args;
    const found = await resolvePackageFile(fileId, ctx.conversationId);
    if ("error" in found) return { ok: false, error: found.error, available: found.available };
    try {
      const { skill, warnings, derived, created, fileCount } = await installSkillPackage(found.buffer, normalizeSkillOverrides(fields), { overwrite: overwrite === true });
      ctx.log("skill installed", { name: skill.name, fileId: found.row.id, created, files: fileCount });
      return {
        ok: true,
        installed: true,
        created,
        skill: summary(toSkillRecord(skill)),
        fileCount,
        warnings,
        derived,
        message: `Skill "/${skill.name}" (${skill.displayName}) is installed with ${fileCount} file${fileCount === 1 ? "" : "s"} and listed under Skills. The user can type /${skill.name} in any chat to use it.`,
      };
    } catch (err) {
      if (err instanceof AppError && err.code === "DUPLICATE_SKILL") {
        const existing = err.details?.existing as { displayName: string } | undefined;
        return { ok: false, code: err.code, error: `${err.message} Choose another name, or pass overwrite:true once the user agrees to replace the installed skill${existing?.displayName ? ` "${existing.displayName}"` : ""}.`, existing: err.details?.existing };
      }
      return packageError(err);
    }
  },
});

export const SKILL_TOOLS = [listSkillsTool, getSkillTool, createSkillTool, updateSkillTool, deleteSkillTool, toggleSkillTool, invokeSkillTool, inspectSkillPackageTool, installSkillTool];
