/**
 * Binary artifacts (PNG, JPG, MP4).
 *
 * The bytes are written to data/artifacts/<conversationId>/<unique>-<name> and
 * only a reference ({ path, mimeType, size }, `path` relative to data/) is
 * stored on the Artifact row. `content` stays empty, so base64 never reaches
 * the prompt, the editor or the version list as if it were text.
 *
 * Inputs accepted for a binary file (see `decodeBinaryInput`):
 *   - `bytes`: raw bytes as a Buffer/Uint8Array, or an array of byte values (JSON)
 *   - `content` with `encoding: "base64"`: a base64 payload, optionally as a `data:` URL
 *   - `content` for a .png/.jpg/.mp4 name without an encoding: taken as base64
 *     when it decodes cleanly to that format (what models tend to send)
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { AppError } from "@/lib/errors";
import { dataPath, fromDataRelative, toDataRelative } from "@/lib/data-dir";
import { MB, formatBytes, sniffMime } from "@/lib/upload/mimeDetect";
import { sanitizeFilename } from "@/lib/upload/storage";

export const BINARY_ARTIFACT_MAX_BYTES = 50 * MB;

export interface BinaryArtifactType {
  mimeType: string;
  kind: string;
  language: string;
  /** What `sniffMime` must report for the bytes. */
  signature: string;
}

/** The formats that can be saved as binary artifacts, by file extension. */
const BINARY_TYPES: Record<string, BinaryArtifactType> = {
  png: { mimeType: "image/png", kind: "image", language: "png", signature: "image/png" },
  jpg: { mimeType: "image/jpeg", kind: "image", language: "jpg", signature: "image/jpeg" },
  jpeg: { mimeType: "image/jpeg", kind: "image", language: "jpg", signature: "image/jpeg" },
  mp4: { mimeType: "video/mp4", kind: "video", language: "mp4", signature: "video/mp4" },
};

export function binaryTypeFor(name: string): BinaryArtifactType | null {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return Object.prototype.hasOwnProperty.call(BINARY_TYPES, ext) ? BINARY_TYPES[ext] : null;
}

/** Reference stored on the Artifact / ArtifactVersion row. A type alias (not an interface) so Prisma accepts it as a Json input. */
export type BinaryArtifactInfo = {
  /** Relative to data/. */
  path: string;
  mimeType: string;
  size: number;
};

export function isBinaryInfo(value: unknown): value is BinaryArtifactInfo {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return typeof v.path === "string" && v.path.length > 0 && typeof v.mimeType === "string" && typeof v.size === "number" && Number.isFinite(v.size) && v.size >= 0;
}

export interface DetectedBinary {
  data: Buffer;
  mimeType: string;
  kind: string;
  language: string;
}

/** Check the file name, the magic bytes and the size limit; throws AppError when any of them does not match. */
export function detectBinaryArtifact(name: string, data: Buffer): DetectedBinary {
  const type = binaryTypeFor(name);
  if (!type) throw new AppError("UNSUPPORTED_FILE", `"${name}" cannot be saved as a binary file; only PNG, JPG and MP4 are supported.`);
  if (data.length === 0) throw new AppError("BAD_REQUEST", `"${name}" is empty.`);
  if (data.length > BINARY_ARTIFACT_MAX_BYTES) {
    throw new AppError("FILE_TOO_LARGE", `"${name}" is ${formatBytes(data.length)}; binary artifacts are limited to ${formatBytes(BINARY_ARTIFACT_MAX_BYTES)}.`);
  }
  const sniffed = sniffMime(data);
  if (sniffed !== type.signature) {
    throw new AppError("UNSUPPORTED_FILE", `"${name}" does not look like a ${type.signature} file${sniffed ? ` (it looks like ${sniffed})` : ""}.`);
  }
  return { data, mimeType: type.mimeType, kind: type.kind, language: type.language };
}

const DATA_URL_RE = /^data:[\w.+-]+\/[\w.+-]+;base64,/i;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const TEXT_ENCODINGS = new Set(["utf8", "utf-8", "text", "plain"]);

/**
 * Strict base64: alphabet characters only, optional padding, and the decoded
 * bytes must re-encode to the same text. Whitespace is ignored (models wrap
 * long payloads). Returns null instead of throwing.
 */
export function tryDecodeBase64(value: string): Buffer | null {
  const compact = value.replace(/\s+/g, "");
  if (!compact || compact.length % 4 === 1 || !BASE64_RE.test(compact)) return null;
  const data = Buffer.from(compact, "base64");
  return data.toString("base64").replace(/=+$/, "") === compact.replace(/=+$/, "") ? data : null;
}

export interface BinaryInput {
  /** Raw bytes: a Buffer/Uint8Array from code, or an array of byte values from JSON. */
  bytes?: unknown;
  /** Text, or a base64 payload (a `data:…;base64,` URL is accepted). */
  content?: unknown;
  encoding?: unknown;
}

function bytesToBuffer(bytes: unknown): Buffer {
  if (Buffer.isBuffer(bytes)) return bytes;
  if (bytes instanceof Uint8Array) return Buffer.from(bytes);
  if (!Array.isArray(bytes)) throw new AppError("BAD_REQUEST", "bytes must be an array of byte values (0-255).");
  if (bytes.length === 0) throw new AppError("BAD_REQUEST", "bytes is empty.");
  if (bytes.length > BINARY_ARTIFACT_MAX_BYTES) throw new AppError("FILE_TOO_LARGE", `bytes are limited to ${formatBytes(BINARY_ARTIFACT_MAX_BYTES)}.`);
  const out = Buffer.alloc(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (typeof b !== "number" || !Number.isInteger(b) || b < 0 || b > 255) throw new AppError("BAD_REQUEST", `bytes[${i}] is not a byte value (0-255).`);
    out[i] = b;
  }
  return out;
}

/**
 * Turn the `bytes` / `content` / `encoding` fields of a create call into bytes.
 * Returns null for a text artifact.
 *
 * `encoding: "base64"` (or a `data:` URL) is strict: invalid base64 throws.
 * Without an encoding, `name` decides: content for a PNG/JPG/MP4 name that
 * decodes to that format's bytes is binary, anything else stays text.
 */
export function decodeBinaryInput(input: BinaryInput, name = ""): Buffer | null {
  if (input.bytes !== undefined && input.bytes !== null) return bytesToBuffer(input.bytes);

  const encoding = typeof input.encoding === "string" ? input.encoding.trim().toLowerCase() : "";
  const content = typeof input.content === "string" ? input.content.trim() : "";
  const dataUrl = content.match(DATA_URL_RE);

  if (encoding === "base64" || dataUrl) {
    const data = tryDecodeBase64(dataUrl ? content.slice(dataUrl[0].length) : content);
    if (!data) throw new AppError("BAD_REQUEST", "content is not valid base64.");
    return data;
  }
  if (encoding) {
    if (!TEXT_ENCODINGS.has(encoding)) {
      throw new AppError("BAD_REQUEST", `Unsupported encoding "${encoding}"; use "utf8" for text or "base64" for PNG, JPG and MP4 bytes.`);
    }
    return null;
  }
  const type = binaryTypeFor(name);
  if (!type) return null;
  const data = tryDecodeBase64(content);
  return data && sniffMime(data) === type.signature ? data : null;
}

export function binaryArtifactDir(conversationId: string): string {
  return dataPath("artifacts", sanitizeFilename(conversationId));
}

/** Write the bytes as data/artifacts/<conversationId>/<unique>-<name>; the artifact row then points at the returned reference. */
export function writeBinaryArtifactFile(conversationId: string, name: string, data: Buffer, mimeType: string): BinaryArtifactInfo {
  const dir = binaryArtifactDir(conversationId);
  mkdirSync(dir, { recursive: true });
  const abs = resolve(dir, `${Date.now().toString(36)}-${randomBytes(6).toString("hex")}-${sanitizeFilename(name)}`);
  writeFileSync(abs, data);
  return { path: toDataRelative(abs), mimeType, size: data.length };
}

export function readBinaryArtifactFile(info: BinaryArtifactInfo): Buffer | null {
  const abs = fromDataRelative(info.path);
  if (!existsSync(abs) || !statSync(abs).isFile()) return null;
  return readFileSync(abs);
}

export function removeBinaryArtifactFile(info: unknown): void {
  if (!isBinaryInfo(info)) return;
  rmSync(fromDataRelative(info.path), { force: true });
}

/** Delete every binary artifact file of a conversation (the conversation itself is being deleted). */
export function removeConversationArtifactFiles(conversationId: string): void {
  rmSync(binaryArtifactDir(conversationId), { recursive: true, force: true });
}

const INLINE_TYPES = /^(image\/(png|jpeg)|video\/mp4)$/;

/** `bytes=start-end` (either side optional) -> inclusive bounds; null when there is no header, undefined when it cannot be satisfied. */
function parseRange(header: string | null, size: number): { start: number; end: number } | null | undefined {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return undefined;
  let start: number;
  let end: number;
  if (m[1] === "") {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start < size && start <= end ? { start, end } : undefined;
}

/**
 * HTTP response with the bytes of a binary artifact (artifact or version). Images
 * and video render inline and honour a single `Range` request (so video can
 * seek); `?download=1` always downloads. The URL outlives content changes, so
 * the response is never cached.
 */
export function binaryFileResponse(request: Request, data: Buffer, info: { mimeType: string }, filename: string): Response {
  const download = new URL(request.url).searchParams.get("download") === "1";
  const inline = !download && INLINE_TYPES.test(info.mimeType);
  const headers: Record<string, string> = {
    "Content-Type": info.mimeType,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    // Defense in depth: even a mislabelled file must never execute on the app's origin.
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": "no-store",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${filename.replace(/"/g, "")}"`,
  };
  const range = inline ? parseRange(request.headers.get("range"), data.length) : null;
  if (range === undefined) return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${data.length}` } });
  if (range) {
    return new Response(new Uint8Array(data.subarray(range.start, range.end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${range.start}-${range.end}/${data.length}`, "Content-Length": String(range.end - range.start + 1) },
    });
  }
  return new Response(new Uint8Array(data), { headers: { ...headers, "Content-Length": String(data.length) } });
}
