import { toErrorResponse } from "@/lib/errors";
import { listSkills, toSkillRecord } from "@/lib/skills/registry";
import { validateSkill } from "@/lib/skills/validate";
import { createSkill } from "@/lib/skills/persist";

export const runtime = "nodejs";

export async function GET() {
  try {
    const skills = await listSkills();
    return Response.json({ skills });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** Create a skill from the form. A SKILL.md is generated and written to data/skills/<name>/. */
export async function POST(request: Request) {
  try {
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const { value, errors } = validateSkill(body);
    if (!value || errors) {
      return Response.json({ error: "BAD_REQUEST", message: "Please fix the highlighted fields.", fields: errors }, { status: 400 });
    }
    const skill = await createSkill(value, { source: value.source === "upload" ? "upload" : "custom" });
    return Response.json({ skill: toSkillRecord(skill) }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
