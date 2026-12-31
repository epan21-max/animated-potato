/**
 * File kind detection for chat uploads (server-side).
 *
 * The extension decides the *kind* (code, image, ...), then the first bytes are
 * sniffed to make sure the content matches: a `.png` that is really a ZIP or an
 * HTML file is rejected. Text-like kinds must not contain NUL bytes.
 */
import { lookup } from "mime-types";
import { AppError } from "@/lib/errors";
import type { FileKind } from "@/lib/ai/protocol";
import { EXTS, extensionOf, kindFromExtension } from "./extensions";

export { ACCEPTED_EXTENSIONS, extensionOf, kindFromExtension } from "./extensions";

export const MB = 1024 * 1024;

/** Maximum size per kind (spec 2.1). */
export const FILE_LIMITS: Record<FileKind, number> = {
  code: 1 * MB,
  image: 5 * MB,
  audio: 10 * MB,
  pdf: 10 * MB,
  zip: 20 * MB,
  text: 5 * MB,
  video: 50 * MB,
};

export const FILE_KIND_LABELS: Record<FileKind, string> = {
  code: "Code",
  image: "Image",
  audio: "Audio",
  pdf: "PDF",
  zip: "ZIP",
  text: "Text",
  video: "Video",
};

/** Hard cap for any chat upload, whatever its kind. The per-kind limits above are stricter; this one is enforced first. */
export const MAX_UPLOAD_BYTES = 50 * MB;
export const MAX_UPLOAD_MESSAGE = `file melebihi batas ${MAX_UPLOAD_BYTES / MB}MB`;

/** Reject a file over the hard cap (413, so clients can tell it from a per-kind limit). */
export function assertUploadSize(size: number): void {
  if (size > MAX_UPLOAD_BYTES) throw new AppError("FILE_TOO_LARGE", MAX_UPLOAD_MESSAGE, { status: 413 });
}

/** Magic-byte sniffing. Returns a canonical MIME type or null when the bytes are not a known binary format. */
export function sniffMime(bytes: Buffer): string | null {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 4 && bytes.toString("ascii", 0, 4) === "GIF8") return "image/gif";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WAVE") return "audio/wav";
  if (bytes.length >= 5 && bytes.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) return "application/zip";
  if (bytes.length >= 3 && bytes.toString("ascii", 0, 3) === "ID3") return "audio/mpeg";
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return "audio/mpeg";
  if (bytes.length >= 4 && bytes.toString("ascii", 0, 4) === "OggS") return "audio/ogg";
  if (bytes.length >= 12) {
    if (bytes.toString("ascii", 4, 8) === "ftyp") {
      const brand = bytes.toString("ascii", 8, 12);
      if (brand.startsWith("M4A") || brand.startsWith("M4B") || brand.startsWith("M4P")) return "audio/mp4";
      return "video/mp4";
    }
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return "video/webm";
  return null;
}

const KIND_MIMES: Record<FileKind, string[]> = {
  code: [],
  image: ["image/png", "image/jpeg", "image/gif", "image/webp"],
  audio: ["audio/mpeg", "audio/wav", "audio/ogg", "audio/mp4"],
  pdf: ["application/pdf"],
  zip: ["application/zip"],
  text: [],
  video: ["video/mp4", "video/webm"],
};

function looksBinary(bytes: Buffer): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 8192));
  for (const b of sample) if (b === 0) return true;
  return false;
}

const MIME_BY_EXT: Record<string, string> = {
  ts: "text/plain", tsx: "text/plain", js: "text/javascript", jsx: "text/javascript", mjs: "text/javascript", cjs: "text/javascript", py: "text/x-python",
  go: "text/x-go", rs: "text/x-rust", md: "text/markdown", txt: "text/plain", log: "text/plain", csv: "text/csv", tsv: "text/tab-separated-values",
  json: "application/json", yaml: "text/yaml", yml: "text/yaml", toml: "text/toml", xml: "application/xml", svg: "image/svg+xml", html: "text/html", htm: "text/html",
  m4a: "audio/mp4", webm: "video/webm", mp4: "video/mp4", dockerfile: "text/x-dockerfile", makefile: "text/x-makefile",
};

function mimeFor(filename: string, kind: FileKind): string {
  // The explicit table wins: `mime-types` maps .ts to video/mp2t, which is wrong for source files.
  const ext = extensionOf(filename);
  if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  const fromLookup = lookup(filename);
  if (fromLookup && !(kind === "code" && /^video\//.test(fromLookup))) return fromLookup;
  return kind === "code" ? "text/plain" : "application/octet-stream";
}

export interface DetectedFile {
  kind: FileKind;
  mimeType: string;
  /** Decoded text for text/code files, null for binary kinds. */
  text: string | null;
}

/** Decide the kind from the name, confirm it with the content, and enforce the per-kind size limit. */
export function detectFile(filename: string, bytes: Buffer): DetectedFile {
  const kind = kindFromExtension(filename);
  if (!kind) {
    throw new AppError("UNSUPPORTED_FILE", `"${filename}" has an unsupported extension. Upload code, text, images, audio, PDF, ZIP or video files.`);
  }
  const limit = FILE_LIMITS[kind];
  if (bytes.length > limit) {
    throw new AppError("FILE_TOO_LARGE", `"${filename}" is ${bytes.length.toLocaleString()} bytes (${formatBytes(bytes.length)}); the limit for ${FILE_KIND_LABELS[kind].toLowerCase()} files is ${formatBytes(limit)}.`);
  }
  if (bytes.length === 0) throw new AppError("UNSUPPORTED_FILE", `"${filename}" is empty.`);

  const sniffed = sniffMime(bytes);
  const expected = KIND_MIMES[kind];

  if (expected.length > 0) {
    if (!sniffed) throw new AppError("UNSUPPORTED_FILE", `"${filename}" does not look like a ${FILE_KIND_LABELS[kind]} file.`);
    if (!expected.includes(sniffed)) throw new AppError("UNSUPPORTED_FILE", `"${filename}" is a ${sniffed} file, not a ${FILE_KIND_LABELS[kind].toLowerCase()} file.`);
  } else if (sniffed || looksBinary(bytes)) {
    // code / text: must be text. A binary signature (or NUL bytes) means the extension lies.
    throw new AppError("UNSUPPORTED_FILE", `"${filename}" contains binary data${sniffed ? ` (${sniffed})` : ""}; upload it with the matching extension instead.`);
  }

  const text = kind === "code" || kind === "text" ? new TextDecoder("utf-8", { fatal: false }).decode(bytes) : null;
  return { kind, mimeType: mimeFor(filename, kind), text };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}

export { EXTS };
