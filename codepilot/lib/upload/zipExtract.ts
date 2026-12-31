/**
 * ZIP attachments in chat. The archive is unpacked into a sibling folder of the
 * upload (`<fileId>-extracted/`), at most 50 entries are listed and the text/code
 * files inside are injected into the prompt (100KB budget, prioritised by extension).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { AppError } from "@/lib/errors";
import { DEFAULT_ZIP_LIMITS, inspectZip, readEntry } from "@/lib/zip/inspect";
import { formatBytes } from "./mimeDetect";
import type { ExtractedFileEntry } from "@/lib/ai/protocol";

export const CHAT_ZIP_MAX_FILES = 50;
export const CHAT_ZIP_CONTENT_BUDGET = 100 * 1024;

const PRIORITY: { pattern: RegExp; rank: number }[] = [
  // A skill package's manifest always reaches the prompt first, however much code the archive holds.
  { pattern: /(^|\/)SKILL\.md$/i, rank: -1 },
  { pattern: /(^|\/)(readme|package\.json|pyproject\.toml|go\.mod|cargo\.toml|requirements\.txt)$/i, rank: 0 },
  { pattern: /\.(ts|tsx|js|jsx|py|go|rs|java|rb|php|cs|swift|kt|c|cpp|h|hpp)$/i, rank: 1 },
  { pattern: /\.(json|ya?ml|toml|md|html|css|scss|sql|sh)$/i, rank: 2 },
  { pattern: /\.(txt|log|csv|env|ini|cfg|xml)$/i, rank: 3 },
];

const BINARY_EXT = /\.(png|jpe?g|gif|webp|mp3|wav|ogg|m4a|mp4|webm|pdf|zip|gz|tar|7z|exe|dll|so|dylib|bin|woff2?|ttf|ico|class|jar|wasm)$/i;

function priorityOf(path: string): number {
  for (const p of PRIORITY) if (p.pattern.test(path)) return p.rank;
  return BINARY_EXT.test(path) ? 99 : 4;
}

export interface ChatZipExtract {
  files: ExtractedFileEntry[];
  promptText: string;
  totalBytes: number;
  contentFiles: number;
}

export function extractChatZip(buffer: Buffer, filename: string, targetDir: string, fileId = ""): ChatZipExtract {
  const entries = inspectZip(buffer, { ...DEFAULT_ZIP_LIMITS, maxFiles: CHAT_ZIP_MAX_FILES, maxFileBytes: 20 * 1024 * 1024, maxTotalBytes: 150 * 1024 * 1024 })
    .filter((e) => !e.path.startsWith("__MACOSX/") && !e.path.split("/").some((s) => s.startsWith("._")))
    .slice(0, CHAT_ZIP_MAX_FILES);

  if (entries.length === 0) throw new AppError("INVALID_ZIP", "The ZIP archive is empty.");

  const files: ExtractedFileEntry[] = [];
  mkdirSync(targetDir, { recursive: true });
  const contents: { path: string; text: string }[] = [];
  let totalBytes = 0;
  let budget = CHAT_ZIP_CONTENT_BUDGET;

  const ordered = [...entries].sort((a, b) => priorityOf(a.path) - priorityOf(b.path) || a.path.localeCompare(b.path));
  const byPath = new Map(ordered.map((e) => [e.path, e]));

  for (const entry of entries) {
    const data = readEntry(entry);
    totalBytes += data.length;
    const dest = resolve(targetDir, entry.path);
    if (!dest.startsWith(resolve(targetDir) + "/")) throw new AppError("PATH_TRAVERSAL", `Invalid path detected: ${entry.path}`);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
    files.push({ name: entry.path, size: entry.size, path: entry.path });
  }

  for (const entry of ordered) {
    if (budget <= 0) break;
    if (BINARY_EXT.test(entry.path) || entry.size > 512 * 1024) continue;
    const data = readEntry(byPath.get(entry.path)!);
    if (data.subarray(0, 2048).includes(0)) continue;
    let text = data.toString("utf8");
    if (text.length > budget) text = `${text.slice(0, budget)}\n[... truncated]`;
    budget -= text.length;
    contents.push({ path: entry.path, text });
  }

  const manifest = entries.map((e) => `- ${e.path} (${formatBytes(e.size)})`).join("\n");
  const body = contents.map((c) => `### ${c.path}\n${c.text.trim()}`).join("\n\n");
  const promptText = [
    `<attached_zip id="${escapeAttr(fileId)}" name="${escapeAttr(filename)}">`,
    `Files (${entries.length}):`,
    manifest,
    "</attached_zip>",
    contents.length > 0 ? `<attached_zip_contents name="${escapeAttr(filename)}">\n${body}\n</attached_zip_contents>` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return { files, promptText, totalBytes, contentFiles: contents.length };
}

function escapeAttr(s: string) {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** True for text-like files inside a ZIP (anything that is not a known binary format). */
export function isTextLikePath(path: string): boolean {
  return !BINARY_EXT.test(path);
}
