import { AppError, toErrorResponse } from "@/lib/errors";
import { toSkillRecord } from "@/lib/skills/registry";
import { parseSkillMd, validateSkillMd } from "@/lib/skills/skillMdParser";
import { parseSkillPackage, SKILL_ZIP_MAX_BYTES, storeSkillZip, writeSkillFolder } from "@/lib/skills/zipHandler";
import { createSkill, updateSkillFromRaw } from "@/lib/skills/persist";
import { db } from "@/lib/db";
import { toJson } from "@/lib/utils";

// ZIP handling needs the file system: Node.js runtime (never edge).
export const runtime = "nodejs";

const MAX_BODY = SKILL_ZIP_MAX_BYTES + 1024 * 1024;

/**
 * POST /api/skills/upload  (multipart/form-data: file, overwrite?)
 * Validates the package in memory, then extracts it to data/skills/<name>/.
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

    // 1. Archive safety + SKILL.md presence.
    const pkg = parseSkillPackage(buffer);
    // 2. Frontmatter validation.
    const parsed = parseSkillMd(pkg.skillMdRaw);
    const { value, errors, warnings } = validateSkillMd(parsed.data);
    if (!value || errors) {
      const field = Object.keys(errors ?? {})[0];
      return Response.json({ error: "INVALID_FRONTMATTER", message: errors?.[field] ?? "Invalid SKILL.md frontmatter.", fields: errors }, { status: 400 });
    }
    // 3. Uniqueness.
    const overwrite = form.get("overwrite") === "true" || form.get("overwrite") === "1";
    const existing = await db.skill.findUnique({ where: { name: value.name } });
    if (existing && !overwrite) {
      return Response.json(
        {
          error: "DUPLICATE_SKILL",
          message: `Skill "${value.name}" already exists`,
          action: "overwrite",
          existing: { id: existing.id, displayName: existing.displayName, source: existing.source },
        },
        { status: 409 },
      );
    }

    const files = pkg.files.map((f) => ({ path: f.path, size: f.size, data: f.data }));
    let skill;
    if (existing) {
      const { skill: updated } = await updateSkillFromRaw(existing.id, pkg.skillMdRaw);
      skill = updated;
      // Replace the package contents on disk and refresh the manifest/zip pointer.
      const manifest = writeSkillFolder(value.name, files);
      const zipPath = storeSkillZip(value.name, buffer);
      skill = await db.skill.update({ where: { id: existing.id }, data: { files: toJson(manifest), zipPath, source: "upload", author: value.author, version: value.version, tags: value.tags, skillMdRaw: pkg.skillMdRaw, systemPrompt: parsed.body } });
    } else {
      skill = await createSkill(
        { name: value.name, displayName: value.displayName, description: value.description, systemPrompt: parsed.body, icon: value.icon, category: value.category, triggers: value.triggers, enabled: value.enabled, autoInvoke: value.autoInvoke, version: value.version, author: value.author, tags: value.tags, source: "upload" },
        { source: "upload", files, zipBuffer: buffer },
      );
    }
    return Response.json({ skill: toSkillRecord(skill), warnings }, { status: existing ? 200 : 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
