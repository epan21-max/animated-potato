import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { buildZip, readSkillFolder, readSkillZip } from "@/lib/skills/zipHandler";
import { buildSkillMd } from "@/lib/skills/skillMdParser";
import { jsonArray } from "@/lib/utils";

export const runtime = "nodejs";

/** GET /api/skills/[id]/export -> the skill as a .zip (original upload bytes when available). */
export async function GET(_request: Request, { params }: RouteContext<"/api/skills/[id]/export">) {
  try {
    const { id } = await params;
    const skill = await db.skill.findUnique({ where: { id } });
    if (!skill) throw new AppError("NOT_FOUND", "Skill not found.");

    const original = readSkillZip(skill.zipPath);
    const buffer = original ?? buildZip(readSkillFolder(skill.name).length ? readSkillFolder(skill.name) : [
      { path: "SKILL.md", data: Buffer.from(skill.skillMdRaw || buildSkillMd({ name: skill.name, displayName: skill.displayName, description: skill.description, icon: skill.icon, category: skill.category, systemPrompt: skill.systemPrompt, triggers: jsonArray(skill.triggers), autoInvoke: skill.autoInvoke, enabled: skill.enabled, version: skill.version, author: skill.author, tags: jsonArray(skill.tags) })) },
    ]);
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${skill.name}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
