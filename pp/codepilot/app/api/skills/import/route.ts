import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { listSkills } from "@/lib/skills/registry";
import { validateSkill } from "@/lib/skills/validate";
import { createSkill, updateSkill } from "@/lib/skills/persist";

export const runtime = "nodejs";

interface ExportFile {
  version?: number;
  skills?: unknown;
}

/** POST /api/skills/import  body: an export document or a bare array of skills. Upserts by name. */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as ExportFile | unknown[] | null;
    const list = Array.isArray(body) ? body : Array.isArray((body as ExportFile | null)?.skills) ? ((body as ExportFile).skills as unknown[]) : null;
    if (!list) throw new AppError("BAD_REQUEST", "Expected { skills: [...] } or an array of skills.", { status: 400 });
    if (list.length > 100) throw new AppError("BAD_REQUEST", "Import at most 100 skills at a time.", { status: 400 });

    const created: string[] = [];
    const updated: string[] = [];
    const skipped: { name: string; reason: string }[] = [];
    for (const raw of list) {
      const input = (raw ?? {}) as Record<string, unknown>;
      const { value, errors } = validateSkill(input);
      if (!value || errors) {
        skipped.push({ name: String(input.name ?? "?"), reason: Object.values(errors ?? {}).join(" ") });
        continue;
      }
      const existing = value.name ? await db.skill.findUnique({ where: { name: value.name } }) : null;
      try {
        if (existing) {
          await updateSkill(existing.id, value);
          updated.push(value.name!);
        } else {
          await createSkill(value, { source: "custom" });
          created.push(value.name!);
        }
      } catch (err) {
        skipped.push({ name: value.name ?? "?", reason: err instanceof Error ? err.message : "Could not import." });
      }
    }
    const skills = await listSkills();
    return Response.json({ created, updated, skipped, skills });
  } catch (err) {
    return toErrorResponse(err);
  }
}
