import { toErrorResponse } from "@/lib/errors";
import { toSkillRecord } from "@/lib/skills/registry";
import { inspectSkillPackage, installSkillPackage, normalizeSkillOverrides } from "@/lib/skills/install";
import { SKILL_ZIP_MAX_BYTES } from "@/lib/skills/zipHandler";

// ZIP handling needs the file system: Node.js runtime (never edge).
export const runtime = "nodejs";

const MAX_BODY = SKILL_ZIP_MAX_BYTES + 1024 * 1024;

/**
 * POST /api/skills/upload  (multipart/form-data)
 *
 *   file                 the .zip package
 *   inspect=1            parse only; returns { inspection } (fields, derived
 *                        defaults, warnings, file list, SKILL.md preview,
 *                        whether the name is taken) without writing anything
 *   fields=<json>        optional overrides (name, displayName, description,
 *                        category, icon, triggers, autoInvoke, tags, enabled)
 *                        applied to the SKILL.md before installing
 *   overwrite=true       replace an installed skill with the same command name
 *
 * Without `inspect`/`fields` the package is installed as-is (missing
 * displayName/category/icon are derived), which keeps older clients working.
 */
export async function POST(request: Request) {
  try {
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > MAX_BODY) {
      return Response.json({ error: "ZIP_TOO_LARGE", message: "Skill packages are limited to 10MB." }, { status: 413 });
    }
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return Response.json({ error: "BAD_REQUEST", message: "Expected multipart/form-data with a file field." }, { status: 400 });
    }
    const file = form.get("file");
    if (!(file instanceof Blob)) {
      return Response.json({ error: "BAD_REQUEST", message: "No ZIP file was uploaded." }, { status: 400 });
    }
    if (file.size > SKILL_ZIP_MAX_BYTES) {
      return Response.json({ error: "ZIP_TOO_LARGE", message: "Skill packages are limited to 10MB." }, { status: 413 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());

    if (form.get("inspect") === "1" || form.get("inspect") === "true") {
      const inspection = await inspectSkillPackage(buffer);
      return Response.json({ inspection, warnings: inspection.warnings }, { status: 200 });
    }

    let overrides = {};
    const fields = form.get("fields");
    if (typeof fields === "string" && fields.trim()) {
      try {
        overrides = normalizeSkillOverrides(JSON.parse(fields));
      } catch {
        return Response.json({ error: "BAD_REQUEST", message: "fields must be a JSON object." }, { status: 400 });
      }
    }
    const overwrite = form.get("overwrite") === "true" || form.get("overwrite") === "1";

    const { skill, warnings, derived, created, fileCount } = await installSkillPackage(buffer, overrides, { overwrite });
    return Response.json({ skill: toSkillRecord(skill), warnings, derived, fileCount, created }, { status: created ? 201 : 200 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
