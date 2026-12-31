/**
 * Where uploaded chat files live.
 *
 *   data/uploads/pending/<fileId>-<filename>        uploaded, not yet sent (new chat)
 *   data/uploads/<conversationId>/<fileId>-<filename> attached to a conversation
 *   .../<fileId>-extracted/                          contents of a ZIP attachment
 *
 * Paths in the database are relative to data/ so the folder can be moved.
 */
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { PENDING_UPLOADS_DIR, UPLOADS_DIR, dataPath, fromDataRelative, toDataRelative } from "@/lib/data-dir";

const MAX_NAME = 120;

/** Keep the file name readable but harmless: no separators, no control characters, bounded length. */
export function sanitizeFilename(name: string): string {
  const base = basename(String(name)).replace(/[\u0000-\u001f\u007f]/g, "").replace(/[\\/:*?"<>|]/g, "_").trim();
  const trimmed = (base || "file").slice(0, MAX_NAME);
  return trimmed === "." || trimmed === ".." ? "file" : trimmed;
}

export function uploadBasename(fileId: string, filename: string): string {
  return `${fileId}-${sanitizeFilename(filename)}`;
}

export function writePendingUpload(fileId: string, filename: string, data: Buffer): string {
  const dir = PENDING_UPLOADS_DIR();
  const abs = resolve(dir, uploadBasename(fileId, filename));
  mkdirSync(dir, { recursive: true });
  writeFileSync(abs, data);
  return toDataRelative(abs);
}

export function extractedDirFor(relPath: string): string {
  const abs = fromDataRelative(relPath);
  const dir = dirname(abs);
  const name = basename(abs);
  const id = name.split("-")[0] ?? name;
  return join(dir, `${id}-extracted`);
}

/** Move a pending upload (and its extracted folder) into the conversation's folder. */
export function attachUpload(relPath: string, conversationId: string): string {
  const abs = fromDataRelative(relPath);
  if (!existsSync(abs)) return relPath;
  const target = resolve(UPLOADS_DIR(), conversationId);
  mkdirSync(target, { recursive: true });
  const dest = join(target, basename(abs));
  if (abs !== dest) renameSync(abs, dest);
  const extracted = extractedDirFor(relPath);
  if (existsSync(extracted)) {
    const destExtracted = extractedDirFor(toDataRelative(dest));
    rmSync(destExtracted, { recursive: true, force: true });
    renameSync(extracted, destExtracted);
  }
  return toDataRelative(dest);
}

export function removeUpload(relPath: string | null | undefined) {
  if (!relPath) return;
  const abs = fromDataRelative(relPath);
  rmSync(abs, { force: true });
  rmSync(extractedDirFor(relPath), { recursive: true, force: true });
}

/** Delete pending uploads older than `maxAgeMs`. Called opportunistically from the upload route. */
export function cleanupPendingUploads(maxAgeMs = 24 * 60 * 60 * 1000) {
  const dir = dataPath("uploads", "pending");
  if (!existsSync(dir)) return;
  const now = Date.now();
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    try {
      if (now - statSync(full).mtimeMs > maxAgeMs) rmSync(full, { recursive: true, force: true });
    } catch {
      /* skip entries we cannot stat */
    }
  }
}
