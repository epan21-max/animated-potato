/**
 * Skill packages (ZIP) <-> disk.
 *
 * Flow for an upload: `parseSkillPackage` validates the archive in memory, the
 * route validates the frontmatter and decides the final folder name, then
 * `writeSkillFolder` extracts the files under data/skills/<name>/ and builds the
 * manifest stored on the Skill row.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { AppError } from "@/lib/errors";
import { SKILL_TMP_DIR, SKILL_ZIPS_DIR, SKILLS_DIR, fromDataRelative, toDataRelative } from "@/lib/data-dir";
import { DEFAULT_ZIP_LIMITS, inspectZip, readEntry } from "@/lib/zip/inspect";
import { ZipBuilder } from "@/lib/zip/build";
import type { SkillFileEntry } from "@/lib/ai/protocol";

export const SKILL_ZIP_MAX_BYTES = 10 * 1024 * 1024;
export const SKILL_SKILL_MD = "SKILL.md";

export interface SkillPackageFile {
  path: string;
  size: number;
  data: Buffer;
}

export interface ParsedSkillPackage {
  /** Folder the SKILL.md sits in, relative to the archive root ("" when at root). */
  root: string;
  skillMdRaw: string;
  files: SkillPackageFile[];
}

/** Locate SKILL.md at the archive root or one level deep and return every file relative to it. */
export function parseSkillPackage(buffer: Buffer): ParsedSkillPackage {
  if (buffer.length > SKILL_ZIP_MAX_BYTES) {
    throw new AppError("ZIP_TOO_LARGE", "Skill package is larger than 10MB.");
  }
  const entries = inspectZip(buffer, { ...DEFAULT_ZIP_LIMITS, maxFiles: 100, maxFileBytes: 5 * 1024 * 1024 });
  if (entries.length === 0) throw new AppError("INVALID_ZIP", "The archive is empty.");

  const rootMd = entries.find((e) => e.path === SKILL_SKILL_MD);
  const nestedMd = entries.find((e) => e.path.split("/").length === 2 && e.path.endsWith(`/${SKILL_SKILL_MD}`) && !e.path.startsWith("."));
  const md = rootMd ?? nestedMd;
  if (!md) {
    throw new AppError("INVALID_ZIP", "Invalid skill package: SKILL.md not found at root. Pastikan file SKILL.md ada di root folder ZIP.", {
      details: { action: "reject" },
    });
  }
  const root = rootMd ? "" : md.path.slice(0, md.path.length - SKILL_SKILL_MD.length - 1);
  const skillMdRaw = readEntry(md).toString("utf8");
  if (skillMdRaw.length > 256 * 1024) throw new AppError("INVALID_FRONTMATTER", "SKILL.md is larger than 256KB.");

  const files: SkillPackageFile[] = entries
    .filter((e) => !e.path.startsWith("__MACOSX/") && !e.path.split("/").some((s) => s.startsWith("._")))
    .map((e) => {
      const rel = root ? e.path.slice(root.length + 1) : e.path;
      return { path: rel, size: e.size, data: readEntry(e) };
    });

  return { root, skillMdRaw, files };
}

export type SkillFileType = SkillFileEntry["type"];

export function classifySkillFile(path: string): SkillFileType {
  const lower = path.toLowerCase();
  if (lower.startsWith("scripts/") || lower.startsWith("bin/")) return "script";
  if (lower.startsWith("templates/")) return "template";
  if (lower.startsWith("assets/") || /\.(png|jpe?g|gif|webp|svg|ico|mp3|wav|ogg|m4a|mp4|webm|woff2?|ttf|pdf)$/i.test(lower)) return "asset";
  if (lower.endsWith(".md") || lower.endsWith(".mdx") || lower.endsWith(".txt")) return "markdown";
  return "other";
}

export function skillFolderPath(name: string): string {
  return resolve(SKILLS_DIR(), name);
}

/** Write the package to data/skills/<name>/ (replacing any previous copy) and return the manifest. */
export function writeSkillFolder(name: string, files: SkillPackageFile[]): SkillFileEntry[] {
  const target = skillFolderPath(name);
  const tmp = resolve(SKILL_TMP_DIR(), `${name}-${Date.now()}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });

  const manifest: SkillFileEntry[] = [];
  try {
    for (const file of files) {
      const dest = resolve(tmp, file.path);
      if (!dest.startsWith(tmp + "/") && dest !== tmp) throw new AppError("PATH_TRAVERSAL", `Invalid path detected: ${file.path}`);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, file.data);
      manifest.push({ path: file.path, size: file.size, type: classifySkillFile(file.path) });
    }
    rmSync(target, { recursive: true, force: true });
    mkdirSync(dirname(target), { recursive: true });
    renameSync(tmp, target);
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true });
    throw err;
  }
  return manifest.sort((a, b) => a.path.localeCompare(b.path));
}

export function deleteSkillFolder(name: string) {
  rmSync(skillFolderPath(name), { recursive: true, force: true });
}

export function readSkillFile(name: string, relativePath: string): Buffer | null {
  const base = skillFolderPath(name);
  const target = resolve(base, relativePath);
  if (!target.startsWith(base + "/")) return null;
  if (!existsSync(target) || !statSync(target).isFile()) return null;
  return readFileSync(target);
}

/** Every file under data/skills/<name>/ (used for the Files tab and ZIP export). */
export function readSkillFolder(name: string): SkillPackageFile[] {
  const base = skillFolderPath(name);
  if (!existsSync(base)) return [];
  const out: SkillPackageFile[] = [];
  const walk = (dir: string) => {
    for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else if (item.isFile()) out.push({ path: relative(base, full).split("\\").join("/"), size: statSync(full).size, data: readFileSync(full) });
    }
  };
  walk(base);
  return out;
}

/** Zip a skill folder for export; more than 500 files aborts with ZIP_TOO_LARGE. */
export function buildZip(files: { path: string; data: Buffer }[]): Buffer {
  const zip = new ZipBuilder();
  for (const f of files) zip.addFile(f.path, f.data);
  return zip.toBuffer();
}

/** Keep the original upload next to the extracted folder so "Export ZIP" can return the exact bytes. */
export function storeSkillZip(name: string, buffer: Buffer): string {
  const dir = SKILL_ZIPS_DIR();
  const file = resolve(dir, `${name}.zip`);
  writeFileSync(file, buffer);
  return toDataRelative(file);
}

export function readSkillZip(zipPath: string | null | undefined): Buffer | null {
  if (!zipPath) return null;
  const file = fromDataRelative(zipPath);
  if (!existsSync(file)) return null;
  return readFileSync(file);
}

export function removeSkillZip(zipPath: string | null | undefined) {
  if (!zipPath) return;
  rmSync(fromDataRelative(zipPath), { force: true });
}
