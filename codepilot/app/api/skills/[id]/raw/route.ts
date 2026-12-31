import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { toSkillRecord } from "@/lib/skills/registry";
import { updateSkillFromRaw } from "@/lib/skills/persist";

export const runtime = "nodejs";

/** GET /api/skills/[id]/raw -> the raw SKILL.md document. */
export async function GET(_request: Request, { params }: RouteContext<"/api/skills/[id]">) {
  try {
    const { id } = await params;
    const skill = await db.skill.findUnique({ where: { id } });
    if (!skill) throw new AppError("NOT_FOUND", "Skill not found.");
    return Response.json({ raw: skill.skillMdRaw, updatedAt: skill.updatedAt.toISOString() });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** PUT /api/skills/[id]/raw { raw } -> parse, validate, update the database and the file on disk. */
export async function PUT(request: Request, { params }: RouteContext<"/api/skills/[id]">) {
  try {
    const { id } = await params;
    const body = ((await request.json().catch(() => null)) ?? {}) as { raw?: unknown };
    if (typeof body.raw !== "string" || !body.raw.trim()) throw new AppError("BAD_REQUEST", "raw must be a non-empty string.");
    if (body.raw.length > 256 * 1024) throw new AppError("INVALID_FRONTMATTER", "SKILL.md is limited to 256KB.");
    const { skill, warnings } = await updateSkillFromRaw(id, body.raw);
    return Response.json({ skill: toSkillRecord(skill), warnings });
  } catch (err) {
    return toErrorResponse(err);
  }
}
