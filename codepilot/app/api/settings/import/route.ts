import { toErrorResponse } from "@/lib/errors";
import { ALL_SECTIONS, mergeSettings, type Settings } from "@/lib/settings/schema";
import { getUserSettings, updateUserSettings } from "@/lib/user-settings";
import { importConversation } from "@/lib/conversations/export";
import { db } from "@/lib/db";
import { parseSkillMd } from "@/lib/skills/skillMdParser";
import { updateSkillFromRaw, createSkill } from "@/lib/skills/persist";
import { jsonArray } from "@/lib/utils";

export const runtime = "nodejs";

/**
 * POST /api/settings/import <- a document from /api/settings/export.
 * Applies the server sections, upserts skills by name (keeping edits to existing
 * ones unless `overwriteSkills` is set) and imports conversations that are not
 * already present. Returns the UI sections for the browser to apply locally.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as { settings?: Partial<Settings>; skills?: { name: string; skillMdRaw?: string; displayName?: string; description?: string; systemPrompt?: string; icon?: string; category?: string; triggers?: string[]; autoInvoke?: boolean; tags?: string[] }[]; conversations?: unknown[]; overwriteSkills?: boolean } | null;
    if (!body || typeof body !== "object") return Response.json({ error: "BAD_REQUEST", message: "Expected a backup document." }, { status: 400 });
    const result: Record<string, unknown> = { settings: 0, skills: 0, conversations: 0, skipped: 0 };
    const patch: Record<string, unknown> = {};
    for (const section of ALL_SECTIONS) if (body.settings?.[section]) patch[section] = body.settings[section];
    if (Object.keys(patch).length) {
      const current = await getUserSettings();
      const merged = mergeSettings(current, patch);
      if (merged.error) return Response.json({ error: "BAD_REQUEST", message: `Invalid settings in the backup: ${merged.error}` }, { status: 400 });
      await updateUserSettings(merged.settings as Settings);
      result.settings = Object.keys(patch).length;
    }
    for (const skill of body.skills ?? []) {
      if (!skill?.name || !skill.skillMdRaw) {
        result.skipped = Number(result.skipped) + 1;
        continue;
      }
      const existing = await db.skill.findUnique({ where: { name: skill.name } });
      if (existing && !body.overwriteSkills) {
        result.skipped = Number(result.skipped) + 1;
        continue;
      }
      const files = [{ path: "SKILL.md", size: Buffer.byteLength(skill.skillMdRaw), data: Buffer.from(skill.skillMdRaw) }];
      if (existing) await updateSkillFromRaw(existing.id, skill.skillMdRaw);
      else {
        const parsed = parseSkillMd(skill.skillMdRaw);
        const data = parsed.data as { displayName?: string; description?: string; icon?: string; category?: string; triggers?: string[]; autoInvoke?: boolean; tags?: string[]; version?: string; author?: string };
        await createSkill(
          {
            name: skill.name,
            displayName: skill.displayName ?? String(data.displayName ?? skill.name),
            description: skill.description ?? String(data.description ?? ""),
            systemPrompt: skill.systemPrompt ?? parsed.body,
            icon: skill.icon ?? String(data.icon ?? "puzzle"),
            category: skill.category ?? String(data.category ?? "custom"),
            triggers: skill.triggers ?? data.triggers ?? [],
            autoInvoke: skill.autoInvoke ?? data.autoInvoke ?? false,
            tags: jsonArray(skill.tags) as string[],
            version: data.version,
            author: data.author,
          },
          { source: "custom", files },
        );
      }
      result.skills = Number(result.skills) + 1;
    }
    for (const doc of body.conversations ?? []) {
      const id = (doc as { conversation?: { id?: string } })?.conversation?.id;
      if (id && (await db.conversation.findUnique({ where: { id }, select: { id: true } }))) {
        result.skipped = Number(result.skipped) + 1;
        continue;
      }
      try {
        await importConversation(doc);
        result.conversations = Number(result.conversations) + 1;
      } catch {
        result.skipped = Number(result.skipped) + 1;
      }
    }
    return Response.json(result);
  } catch (err) {
    return toErrorResponse(err);
  }
}
