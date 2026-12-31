import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { toSkillRecord } from "@/lib/skills/registry";
import { validateSkill } from "@/lib/skills/validate";
import { deleteSkill, ensureFolder, updateSkill } from "@/lib/skills/persist";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: RouteContext<"/api/skills/[id]">) {
  try {
    const { id } = await params;
    const skill = await db.skill.findUnique({ where: { id } });
    if (!skill) throw new AppError("NOT_FOUND", "Skill not found.");
    await ensureFolder(skill);
    const fresh = await db.skill.findUnique({ where: { id } });
    return Response.json({ skill: toSkillRecord(fresh!) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** Edit tab: metadata + prompt. Regenerates SKILL.md and rewrites it on disk. */
export async function PATCH(request: Request, { params }: RouteContext<"/api/skills/[id]">) {
  try {
    const { id } = await params;
    const existing = await db.skill.findUnique({ where: { id } });
    if (!existing) throw new AppError("NOT_FOUND", "Skill not found.");
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const { value, errors } = validateSkill(body, { partial: true });
    if (!value || errors) {
      return Response.json({ error: "BAD_REQUEST", message: "Please fix the highlighted fields.", fields: errors }, { status: 400 });
    }
    const skill = await updateSkill(id, value);
    return Response.json({ skill: toSkillRecord(skill) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext<"/api/skills/[id]">) {
  try {
    const { id } = await params;
    await deleteSkill(id);
    return new Response(null, { status: 204 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
