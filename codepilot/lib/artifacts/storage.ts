/**
 * Artifact persistence. Every content change keeps the previous text as an
 * ArtifactVersion row so the history panel can restore it.
 *
 * Binary artifacts (PNG, JPG, MP4) keep their bytes in data/artifacts/…; the
 * row only stores a reference in `binary` and `content` stays empty. Switching
 * between binary and text archives whatever was there before as a version.
 */
import { Prisma, type Artifact } from "@prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { detectArtifacts, kindForFile, normalizeVirtualPath, type DetectedArtifact } from "./detector";
import { detectBinaryArtifact, isBinaryInfo, readBinaryArtifactFile, removeBinaryArtifactFile, writeBinaryArtifactFile, type BinaryArtifactInfo, type DetectedBinary } from "./binary";
import type { ArtifactRecord, ArtifactRef } from "@/lib/ai/protocol";

export type ArtifactWithCount = Prisma.ArtifactGetPayload<{ include: { _count: { select: { versions: true } } } }>;

export function toArtifactRecord(a: ArtifactWithCount): ArtifactRecord {
  const binary = isBinaryInfo(a.binary) ? a.binary : null;
  return {
    id: a.id,
    conversationId: a.conversationId,
    name: a.name,
    path: a.path,
    content: a.content,
    binary: binary ? { mimeType: binary.mimeType, size: binary.size, url: `/api/artifacts/${a.id}/raw` } : null,
    language: a.language,
    kind: a.kind,
    source: a.source,
    size: binary ? binary.size : Buffer.byteLength(a.content, "utf8"),
    versionCount: a._count.versions,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export const includeVersionCount = { _count: { select: { versions: true } } } as const;

export interface UpsertInput {
  conversationId: string;
  name: string;
  path?: string;
  /** Text content. Ignored when `data` is set. */
  content: string;
  /** Raw bytes of a PNG, JPG or MP4 file: the artifact is saved as a binary file instead of text. */
  data?: Buffer;
  language?: string;
  kind?: string;
  source: "llm" | "user" | "skill";
}

/** True when the row already holds exactly this text or these bytes. */
function isUnchanged(existing: Artifact, content: string, binary: DetectedBinary | null): boolean {
  if (binary) {
    const current = isBinaryInfo(existing.binary) ? existing.binary : null;
    return !!current && current.size === binary.data.length && current.mimeType === binary.mimeType && readBinaryArtifactFile(current)?.equals(binary.data) === true;
  }
  return !existing.binary && existing.content === content;
}

/** Overwrite an artifact: archive the previous text or bytes as a version, then point the row at the new content. */
async function replaceArtifact(existing: Artifact, next: { content: string; binary: DetectedBinary | null; name: string; language: string; kind: string; source: string }): Promise<ArtifactWithCount> {
  const previousBinary = isBinaryInfo(existing.binary) ? existing.binary : null;
  const stored = next.binary ? writeBinaryArtifactFile(existing.conversationId, next.name, next.binary.data, next.binary.mimeType) : null;
  try {
    await db.$transaction([
      db.artifactVersion.create({ data: previousBinary ? { artifactId: existing.id, content: "", binary: previousBinary } : { artifactId: existing.id, content: existing.content } }),
      db.artifact.update({
        where: { id: existing.id },
        data: { content: next.binary ? "" : next.content, binary: stored ?? Prisma.DbNull, name: next.name, language: next.language, kind: next.kind, source: next.source },
      }),
    ]);
  } catch (err) {
    if (stored) removeBinaryArtifactFile(stored);
    throw err;
  }
  return (await db.artifact.findUnique({ where: { id: existing.id }, include: includeVersionCount }))!;
}

/**
 * Create the artifact or update it in place (archiving the previous content as a
 * version). With `data` the file is saved as a binary file (PNG, JPG or MP4 only,
 * checked by extension and magic bytes) and `content` is ignored.
 */
export async function upsertArtifact(input: UpsertInput): Promise<{ artifact: ArtifactWithCount; created: boolean }> {
  if (!input.conversationId) throw new AppError("BAD_REQUEST", "conversationId is required.");
  const path = normalizeVirtualPath(input.path || input.name);
  const name = input.name.split("/").pop() || path.split("/").pop() || "untitled.txt";
  const binary = input.data ? detectBinaryArtifact(name, input.data) : null;
  const content = binary ? "" : String(input.content ?? "");
  if (!binary) {
    if (!content.trim()) throw new AppError("BAD_REQUEST", "Artifact content is empty.");
    if (content.length > 2_000_000) throw new AppError("FILE_TOO_LARGE", "Artifacts are limited to 2MB of text.");
  }
  const language = input.language || binary?.language || "text";
  const kind = input.kind || binary?.kind || kindForFile(name, language);

  const existing = await db.artifact.findUnique({ where: { conversationId_path: { conversationId: input.conversationId, path } }, include: includeVersionCount });
  if (existing) {
    if (isUnchanged(existing, content, binary)) return { artifact: existing, created: false };
    return { artifact: await replaceArtifact(existing, { content, binary, name, language, kind, source: input.source }), created: false };
  }

  const stored = binary ? writeBinaryArtifactFile(input.conversationId, name, binary.data, binary.mimeType) : null;
  try {
    const artifact = await db.artifact.create({
      data: { conversationId: input.conversationId, name, path, content, binary: stored ?? Prisma.DbNull, language, kind, source: input.source },
      include: includeVersionCount,
    });
    return { artifact, created: true };
  } catch (err) {
    if (stored) removeBinaryArtifactFile(stored);
    throw err;
  }
}

/** Persist every detected file of a finished assistant reply. */
export async function createDetectedArtifacts(conversationId: string, detected: DetectedArtifact[], source: "llm" | "skill" = "llm"): Promise<ArtifactRef[]> {
  const refs: ArtifactRef[] = [];
  for (const d of detected) {
    const { artifact, created } = await upsertArtifact({ conversationId, name: d.name, path: d.path, content: d.code, language: d.language, kind: d.kind, source });
    refs.push({ id: artifact.id, name: artifact.name, path: artifact.path, language: artifact.language, kind: artifact.kind, created });
  }
  return refs;
}

/** Detect and persist artifacts from a message body. */
export async function extractArtifactsFromMessage(conversationId: string, content: string, minLines = 15, requested: string[] = []): Promise<ArtifactRef[]> {
  const detected = detectArtifacts(content, { minLines, requested });
  if (detected.length === 0) return [];
  return createDetectedArtifacts(conversationId, detected);
}

export async function listArtifacts(conversationId: string): Promise<ArtifactRecord[]> {
  const rows = await db.artifact.findMany({ where: { conversationId }, orderBy: [{ path: "asc" }], include: includeVersionCount });
  return rows.map(toArtifactRecord);
}

export async function getArtifact(id: string): Promise<ArtifactWithCount> {
  const artifact = await db.artifact.findUnique({ where: { id }, include: includeVersionCount });
  if (!artifact) throw new AppError("NOT_FOUND", "Artifact not found.");
  return artifact;
}

/** The bytes behind a binary artifact, for the `/raw` route. */
export async function getArtifactBinary(id: string): Promise<{ artifact: Artifact; data: Buffer; info: BinaryArtifactInfo }> {
  const artifact = await db.artifact.findUnique({ where: { id } });
  if (!artifact) throw new AppError("NOT_FOUND", "Artifact not found.");
  if (!isBinaryInfo(artifact.binary)) throw new AppError("BAD_REQUEST", "This artifact has no binary file.");
  const data = readBinaryArtifactFile(artifact.binary);
  if (!data) throw new AppError("NOT_FOUND", "The file is no longer on disk.");
  return { artifact, data, info: artifact.binary };
}

/** The bytes behind an earlier binary version, for the versions `/raw` route. */
export async function getVersionBinary(artifactId: string, versionId: string): Promise<{ data: Buffer; info: BinaryArtifactInfo; name: string }> {
  const artifact = await db.artifact.findUnique({ where: { id: artifactId }, select: { name: true } });
  if (!artifact) throw new AppError("NOT_FOUND", "Artifact not found.");
  const version = await db.artifactVersion.findUnique({ where: { id: versionId } });
  if (!version || version.artifactId !== artifactId) throw new AppError("NOT_FOUND", "Version not found.");
  if (!isBinaryInfo(version.binary)) throw new AppError("BAD_REQUEST", "This version has no binary file.");
  const data = readBinaryArtifactFile(version.binary);
  if (!data) throw new AppError("NOT_FOUND", "The file of this version is no longer on disk.");
  return { data, info: version.binary, name: artifact.name };
}

export async function updateArtifactContent(id: string, content: string): Promise<ArtifactWithCount> {
  const existing = await getArtifact(id);
  if (existing.binary) {
    // Text replaces the binary file; the bytes are kept as a version.
    if (!content.trim()) throw new AppError("BAD_REQUEST", "Artifact content is empty.");
    return replaceArtifact(existing, { content, binary: null, name: existing.name, language: existing.language, kind: kindForFile(existing.name, existing.language), source: existing.source });
  }
  if (existing.content !== content) {
    await db.$transaction([
      db.artifactVersion.create({ data: { artifactId: id, content: existing.content } }),
      db.artifact.update({ where: { id }, data: { content } }),
    ]);
  }
  return getArtifact(id);
}

export async function renameArtifact(id: string, patch: { name?: string; path?: string }): Promise<ArtifactWithCount> {
  const existing = await getArtifact(id);
  const name = patch.name?.trim() || existing.name;
  const path = patch.path ? normalizeVirtualPath(patch.path) : existing.path;
  if (path !== existing.path) {
    const clash = await db.artifact.findUnique({ where: { conversationId_path: { conversationId: existing.conversationId, path } } });
    if (clash && clash.id !== id) throw new AppError("CONFLICT", `An artifact already exists at ${path}.`);
  }
  return db.artifact.update({ where: { id }, data: { name, path, language: existing.language }, include: includeVersionCount });
}

export async function listVersions(id: string) {
  const existing = await getArtifact(id);
  const versions = await db.artifactVersion.findMany({ where: { artifactId: id }, orderBy: { createdAt: "desc" }, take: 100 });
  return {
    current: { content: existing.content, updatedAt: existing.updatedAt.toISOString() },
    versions: versions.map((v) => {
      const binary = isBinaryInfo(v.binary) ? v.binary : null;
      return { id: v.id, content: v.content, createdAt: v.createdAt.toISOString(), binary: binary ? { mimeType: binary.mimeType, size: binary.size, url: `/api/artifacts/${id}/versions/${v.id}/raw` } : null };
    }),
  };
}

export async function restoreVersion(id: string, versionId: string): Promise<ArtifactWithCount> {
  const version = await db.artifactVersion.findUnique({ where: { id: versionId } });
  if (!version || version.artifactId !== id) throw new AppError("NOT_FOUND", "Version not found.");
  const previousBinary = isBinaryInfo(version.binary) ? version.binary : null;
  if (!previousBinary) return updateArtifactContent(id, version.content);
  const data = readBinaryArtifactFile(previousBinary);
  if (!data) throw new AppError("NOT_FOUND", "The file of this version is no longer on disk.");
  const existing = await getArtifact(id);
  return replaceArtifact(existing, { content: "", binary: detectBinaryArtifact(existing.name, data), name: existing.name, language: existing.language, kind: existing.kind, source: existing.source });
}

export async function deleteArtifact(id: string) {
  const artifact: (Artifact & { versions: { binary: Prisma.JsonValue | null }[] }) | null = await db.artifact.findUnique({ where: { id }, include: { versions: { select: { binary: true } } } });
  if (!artifact) throw new AppError("NOT_FOUND", "Artifact not found.");
  await db.artifact.delete({ where: { id } });
  removeBinaryArtifactFile(artifact.binary);
  for (const v of artifact.versions) removeBinaryArtifactFile(v.binary);
}
