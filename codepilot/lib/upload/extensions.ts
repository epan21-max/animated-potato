/**
 * Extension tables shared by the server (validation) and the browser (file picker).
 * This module must stay free of Node-only imports.
 */
import type { FileKind } from "@/lib/ai/protocol";

export const CODE_EXT = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "rs", "java", "kt", "kts", "c", "h", "cpp", "hpp", "cc", "cs", "rb", "php", "swift", "scala",
  "sh", "bash", "zsh", "ps1", "sql", "html", "htm", "css", "scss", "less", "json", "jsonc", "yaml", "yml", "toml", "xml", "svg", "vue", "svelte",
  "dart", "lua", "r", "graphql", "gql", "proto", "ini", "cfg", "conf", "env", "dockerfile", "makefile", "gradle", "properties", "tex", "md", "markdown",
]);
export const TEXT_EXT = new Set(["txt", "log", "csv", "tsv"]);
export const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
export const AUDIO_EXT = new Set(["mp3", "wav", "ogg", "m4a"]);
export const VIDEO_EXT = new Set(["mp4", "webm"]);
export const PDF_EXT = new Set(["pdf"]);
export const ZIP_EXT = new Set(["zip"]);

export const EXTS: Record<FileKind, Set<string>> = { code: CODE_EXT, image: IMAGE_EXT, audio: AUDIO_EXT, pdf: PDF_EXT, zip: ZIP_EXT, text: TEXT_EXT, video: VIDEO_EXT };

/** Accept set for the file picker (everything the backend accepts). */
export const ACCEPTED_EXTENSIONS = [...new Set([...CODE_EXT, ...TEXT_EXT, ...IMAGE_EXT, ...AUDIO_EXT, ...VIDEO_EXT, ...PDF_EXT, ...ZIP_EXT])].map((e) => `.${e}`).join(",");

export function extensionOf(filename: string): string {
  const lower = filename.toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot === -1) return lower;
  const ext = lower.slice(dot + 1);
  if (!ext && dot === 0) return lower;
  return ext || lower;
}

export function kindFromExtension(filename: string): FileKind | null {
  const lower = filename.toLowerCase();
  const ext = extensionOf(filename);
  for (const kind of Object.keys(EXTS) as FileKind[]) {
    if (EXTS[kind].has(ext)) return kind;
  }
  if (lower === "dockerfile" || lower === "makefile" || lower.endsWith(".env") || lower === ".env" || lower === ".gitignore") return "code";
  return null;
}
