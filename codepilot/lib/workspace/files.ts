/**
 * WorkspaceManager: the virtual file system of the website builder.
 * Files live in SQLite (one row per conversation + path), not on disk, so a
 * project is a conversation artefact that is exported, backed up and deleted
 * together with the chat.
 */
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Settings } from "@/lib/settings/schema";
import { templateFiles, type ProjectTemplate } from "./templates";

export const MAX_PATH_LENGTH = 200;

const LANGUAGE_BY_EXT: Record<string, string> = {
  html: "html", htm: "html", css: "css", js: "js", mjs: "js", cjs: "js", jsx: "jsx", ts: "ts", tsx: "tsx", json: "json", md: "markdown", mdx: "markdown", txt: "text", svg: "svg", xml: "xml", yml: "yaml", yaml: "yaml", toml: "toml", py: "python", csv: "csv", map: "json",
};

export function languageForPath(path: string): string {
  const ext = path.toLowerCase().split(".").pop() ?? "";
  return LANGUAGE_BY_EXT[ext] ?? (ext ? ext : "text");
}

export interface WorkspaceLimits {
  maxFiles: number;
  maxFileBytes: number;
}

/** Normalise a workspace path: forward slashes, no drive/leading slash, no traversal. */
export function normalizeWorkspacePath(raw: string): string {
  const clean = String(raw ?? "").trim().replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/{2,}/g, "/").replace(/\/+$/, "");
  if (!clean) throw new AppError("BAD_REQUEST", "path is required.");
  if (clean.length > MAX_PATH_LENGTH) throw new AppError("BAD_REQUEST", `path is longer than ${MAX_PATH_LENGTH} characters.`);
  if (clean.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) throw new AppError("PATH_TRAVERSAL", "path must not contain '.' or '..' segments.");
  if (/[\u0000-\u001f:]/.test(clean)) throw new AppError("BAD_REQUEST", "path contains an invalid character.");
  return clean;
}

export interface WorkspaceFileRecord {
  path: string;
  language: string;
  size: number;
  updatedAt: string;
}

export class WorkspaceManager {
  constructor(
    readonly conversationId: string,
    readonly limits: WorkspaceLimits,
  ) {}

  static fromSettings(conversationId: string, settings: Settings) {
    return new WorkspaceManager(conversationId, { maxFiles: settings.capabilities.maxFilesPerProject, maxFileBytes: settings.capabilities.maxFileSizeKb * 1024 });
  }

  async project() {
    return db.project.findUnique({ where: { conversationId: this.conversationId } });
  }

  async list(): Promise<WorkspaceFileRecord[]> {
    const rows = await db.workspaceFile.findMany({ where: { conversationId: this.conversationId }, orderBy: { path: "asc" } });
    return rows.map((f) => ({ path: f.path, language: f.language, size: Buffer.byteLength(f.content, "utf8"), updatedAt: f.updatedAt.toISOString() }));
  }

  async read(path: string) {
    const file = await db.workspaceFile.findUnique({ where: { conversationId_path: { conversationId: this.conversationId, path: normalizeWorkspacePath(path) } } });
    return file ?? null;
  }

  async exists(path: string) {
    return Boolean(await this.read(path));
  }

  async write(path: string, content: string): Promise<{ path: string; size: number; created: boolean; language: string }> {
    const clean = normalizeWorkspacePath(path);
    if (typeof content !== "string") throw new AppError("BAD_REQUEST", "content must be a string.");
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > this.limits.maxFileBytes) {
      throw new AppError("FILE_TOO_LARGE", `"${clean}" is ${Math.round(bytes / 1024)}KB; the limit is ${Math.round(this.limits.maxFileBytes / 1024)}KB per file (Settings → Capabilities).`);
    }
    const existing = await db.workspaceFile.findUnique({ where: { conversationId_path: { conversationId: this.conversationId, path: clean } } });
    if (!existing) {
      const count = await db.workspaceFile.count({ where: { conversationId: this.conversationId } });
      if (count >= this.limits.maxFiles) {
        throw new AppError("BAD_REQUEST", `The project already has ${count} files; the limit is ${this.limits.maxFiles} (Settings → Capabilities). Delete a file first.`);
      }
    }
    const language = languageForPath(clean);
    const row = existing
      ? await db.workspaceFile.update({ where: { id: existing.id }, data: { content, language } })
      : await db.workspaceFile.create({ data: { conversationId: this.conversationId, path: clean, content, language } });
    return { path: row.path, size: bytes, created: !existing, language: row.language };
  }

  async remove(path: string) {
    const clean = normalizeWorkspacePath(path);
    const existing = await db.workspaceFile.findUnique({ where: { conversationId_path: { conversationId: this.conversationId, path: clean } } });
    if (!existing) throw new AppError("NOT_FOUND", `"${clean}" does not exist.`);
    await db.workspaceFile.delete({ where: { id: existing.id } });
    return clean;
  }

  async rename(from: string, to: string) {
    const source = normalizeWorkspacePath(from);
    const target = normalizeWorkspacePath(to);
    const existing = await this.read(source);
    if (!existing) throw new AppError("NOT_FOUND", `"${source}" does not exist.`);
    if (source === target) return { from: source, to: target };
    if (await this.exists(target)) throw new AppError("CONFLICT", `"${target}" already exists.`);
    const row = await db.workspaceFile.update({ where: { id: existing.id }, data: { path: target, language: languageForPath(target) } });
    return { from: source, to: row.path };
  }

  /** Create or update the project row; scaffold the template files when the workspace is empty (or `reset`). */
  async createProject(input: { name: string; description?: string; template: string; reset?: boolean }) {
    const template = (["static", "vanilla", "landing-page", "react", "next"].includes(input.template) ? input.template : "static") as ProjectTemplate;
    const name = input.name.trim().slice(0, 80) || "My project";
    let project = await this.project();
    if (project) {
      project = await db.project.update({ where: { id: project.id }, data: { name, description: input.description ?? project.description, template } });
    } else {
      project = await db.project.create({ data: { conversationId: this.conversationId, name, description: input.description ?? null, template } });
    }
    if (input.reset) await db.workspaceFile.deleteMany({ where: { conversationId: this.conversationId } });
    const count = await db.workspaceFile.count({ where: { conversationId: this.conversationId } });
    let created = 0;
    if (count === 0) {
      for (const file of templateFiles(template, name)) {
        await db.workspaceFile.create({ data: { conversationId: this.conversationId, path: file.path, content: file.content, language: languageForPath(file.path) } });
        created += 1;
      }
    }
    return { project, filesCreated: created, template };
  }

  async clear() {
    const deleted = await db.workspaceFile.deleteMany({ where: { conversationId: this.conversationId } });
    await db.project.deleteMany({ where: { conversationId: this.conversationId } });
    return deleted.count;
  }
}
