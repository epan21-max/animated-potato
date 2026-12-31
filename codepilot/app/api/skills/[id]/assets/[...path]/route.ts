import { lookup } from "mime-types";
import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { readSkillFile } from "@/lib/skills/zipHandler";
import { jsonArray } from "@/lib/utils";
import type { SkillFileEntry } from "@/lib/ai/protocol";

export const runtime = "nodejs";

/**
 * GET /api/skills/[id]/assets/<path> -> a file inside the skill package.
 * Only files listed in the manifest can be served; anything that could execute in
 * the browser (html, svg, js) is downloaded instead of rendered.
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/skills/[id]/assets/[...path]">) {
  try {
    const { id, path } = await params;
    const skill = await db.skill.findUnique({ where: { id } });
    if (!skill) throw new AppError("NOT_FOUND", "Skill not found.");
    const relative = path.map((s: string) => decodeURIComponent(s)).join("/");
    const manifest = jsonArray<SkillFileEntry>(skill.files);
    if (!manifest.some((f) => f.path === relative)) throw new AppError("NOT_FOUND", "File not found in this skill.");
    const data = readSkillFile(skill.name, relative);
    if (!data) throw new AppError("NOT_FOUND", "File not found in this skill.");
    const type = lookup(relative) || "application/octet-stream";
    const inline = /^(image\/(png|jpeg|gif|webp)|audio\/|video\/|font\/|text\/plain|application\/json|text\/markdown)/.test(type) && !/svg|html/.test(type);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": type,
        "Content-Disposition": inline ? "inline" : `attachment; filename="${relative.split("/").pop()}"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=60",
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
