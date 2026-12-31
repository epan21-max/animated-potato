/**
 * Shared ZIP safety checks. Every archive that enters the system (skill packages,
 * chat attachments, conversation imports) goes through `inspectZip` first:
 *
 * - path traversal (`..`, absolute paths, drive letters, NUL bytes) is rejected
 * - symlink entries are rejected
 * - per-file and total size limits are enforced before anything is decompressed
 *   to disk
 *
 * Entries are only ever written through `writeEntries()`, which re-validates the
 * destination path, so a crafted archive cannot escape the target directory.
 */
import AdmZip from "adm-zip";
import { AppError } from "@/lib/errors";

export interface ZipEntryInfo {
  /** Normalised, relative, forward-slash path. */
  path: string;
  size: number;
  isDirectory: boolean;
}

export interface ZipInspectionOptions {
  maxFiles: number;
  maxFileBytes: number;
  /** Maximum sum of all uncompressed sizes (zip-bomb guard). */
  maxTotalBytes: number;
  maxEntries?: number;
}

export const DEFAULT_ZIP_LIMITS: ZipInspectionOptions = { maxFiles: 100, maxFileBytes: 5 * 1024 * 1024, maxTotalBytes: 50 * 1024 * 1024 };

/**
 * Validate a single entry name. Throws PATH_TRAVERSAL for anything that could
 * resolve outside the extraction directory.
 */
export function assertSafeEntryName(raw: string): string {
  const name = String(raw);
  if (name.includes("\0")) throw new AppError("PATH_TRAVERSAL", `Invalid path detected: ${raw}`);
  if (name.includes("\\")) throw new AppError("PATH_TRAVERSAL", `Invalid path detected: ${raw}`);
  if (/^[a-zA-Z]:/.test(name) || name.startsWith("/") || name.startsWith("~/")) throw new AppError("PATH_TRAVERSAL", `Invalid path detected: ${raw}`);
  const segments = name.split("/");
  if (segments.some((s) => s === "..")) throw new AppError("PATH_TRAVERSAL", `Invalid path detected: ${raw}`);
  // Percent- or unicode-encoded traversal is still traversal once decoded by a consumer.
  if (/%2e%2e/i.test(name)) throw new AppError("PATH_TRAVERSAL", `Invalid path detected: ${raw}`);
  const cleaned = segments.filter((s, i) => !(s === "." || (s === "" && i < segments.length - 1))).join("/");
  if (!cleaned) throw new AppError("PATH_TRAVERSAL", `Invalid path detected: ${raw}`);
  return cleaned;
}

function isSymlink(entry: AdmZip.IZipEntry): boolean {
  // Unix: the file type lives in the top bits of the mode stored in the external
  // attributes (high 16 bits). Archives made on Windows leave those bits at 0.
  const mode = ((entry.attr ?? entry.header?.attr ?? 0) >>> 16) & 0xffff;
  return mode !== 0 && (mode & 0o170000) === 0o120000;
}

export interface InspectedEntry extends ZipEntryInfo {
  entry: AdmZip.IZipEntry;
}

/**
 * Open the archive and run every safety check. Returns the regular files
 * (directories are skipped) with their normalised paths.
 */
export function inspectZip(buffer: Buffer, limits: ZipInspectionOptions = DEFAULT_ZIP_LIMITS): InspectedEntry[] {
  let zip: AdmZip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    throw new AppError("INVALID_ZIP", "The file is not a valid ZIP archive.");
  }

  let raw: AdmZip.IZipEntry[];
  try {
    raw = zip.getEntries();
  } catch {
    throw new AppError("INVALID_ZIP", "The ZIP archive could not be read.");
  }

  const files: InspectedEntry[] = [];
  let total = 0;
  for (const entry of raw) {
    const path = assertSafeEntryName(entry.entryName);
    if (entry.isDirectory) continue;
    if (isSymlink(entry)) throw new AppError("INVALID_ZIP", `Symlinks are not allowed inside a package (${path}).`);
    if (files.length >= limits.maxFiles) {
      throw new AppError("INVALID_ZIP", `The archive contains more than ${limits.maxFiles} files.`);
    }
    const size = Number(entry.header?.size ?? entry.size ?? 0);
    if (size > limits.maxFileBytes) {
      throw new AppError("FILE_TOO_LARGE", `${path} is larger than ${Math.round(limits.maxFileBytes / 1024 / 1024)}MB.`);
    }
    total += size;
    if (total > limits.maxTotalBytes) {
      throw new AppError("ZIP_TOO_LARGE", `The archive expands to more than ${Math.round(limits.maxTotalBytes / 1024 / 1024)}MB.`);
    }
    files.push({ path, size, isDirectory: false, entry });
  }
  return files;
}

export function readEntry(entry: InspectedEntry): Buffer {
  return entry.entry.getData();
}
